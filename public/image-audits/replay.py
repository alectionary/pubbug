from pathlib import Path
import hashlib
import json
from urllib.request import urlopen
import cv2 as cv
import numpy as np
import pymupdf

def crop(doc, rect):
    page, ref, left, top, right, bottom = rect
    assert ref in {image[0] for image in doc[page - 1].get_images()}
    gray = pymupdf.Pixmap(pymupdf.csGRAY, pymupdf.Pixmap(doc, ref))
    return np.frombuffer(gray.samples, np.uint8).reshape(gray.height, gray.width)[top:bottom, left:right].copy()

def mask(image, pid):
    result = np.full(image.shape, 255, np.uint8)
    if pid == '10266045':
        result[round(len(image) * .8):] = 0
    return result

def detail(image):
    data = image.astype(np.float32)
    return data - cv.GaussianBlur(data, (0, 0), 2)

def replay(save):
    for pid, study in json.loads(Path(__file__).with_name('pairs.json').read_text()).items():
        data = urlopen(study['pdf'], timeout=60).read()
        if hashlib.sha256(data).hexdigest() != study['sha256']:
            raise ValueError('Different source PDF for ' + pid)
        with pymupdf.open(stream=data, filetype='pdf') as doc:
            for pair in study['pairs']:
                a = crop(doc, pair['source_rect'])
                b = crop(doc, pair['target_rect'])
                matrix = np.array(pair['matrix'])
                size = b.shape[::-1]
                aligned = cv.warpAffine(a, matrix, size)
                overlap = cv.warpAffine(mask(a, pid), matrix, size) & mask(b, pid)
                inside = cv.erode(overlap, np.ones((7, 7), np.uint8), borderValue=0) == 255
                score = np.corrcoef(detail(aligned)[inside], detail(b)[inside])[0, 1]
                print(pair['tag'], round(float(score), 4))
                if pid == '8322060':
                    for name, region in [('S1PR3', np.s_[9:36, 10:161]), ('GAPDH', np.s_[57:86, 10:161])]:
                        left, right = detail(aligned)[region], detail(b)[region]
                        match = np.corrcoef(left.ravel(), right.ravel())[0, 1]
                        shifts = [np.corrcoef(np.roll(left, dx, axis=1).ravel(), right.ravel())[0, 1] for dx in (8, -8, 25, -25, 48, -48, 70, -70)]
                        print(name, 'interior', round(float(match), 4), 'best circular shift', round(float(max(shifts)), 4))
                        assert match > max(shifts)
                if abs(score - pair['hp']) > .002:
                    raise ValueError('Unexpected correlation')
                y, x = np.nonzero(inside)
                for suffix, im in [('a', aligned), ('b', b)]:
                    tile = np.where(inside, im, 168)[y.min():y.max()+1, x.min():x.max()+1]
                    save(pair['tag'] + '-' + suffix + '.png', cv.imencode('.png', tile)[1].tobytes())

if __name__ == '__main__':
    replay(lambda name, data: Path(name).write_bytes(data))
