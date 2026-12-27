from hashlib import sha256
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import pymupdf
from PIL import Image, ImageFilter


def figure(identifier, digest):
    name = identifier + ".1"
    path = Path(identifier + ".pdf")
    data = path.read_bytes() if path.exists() else urlopen(
        f"https://pmc-oa-opendata.s3.amazonaws.com/{name}/{name}.pdf", timeout=45
    ).read()
    if sha256(data).hexdigest() != digest:
        raise ValueError(f"{name} differs from the PDF reviewed")
    with pymupdf.open(stream=data, filetype="pdf") as doc:
        page = doc[6]
        image, = page.get_images()
        pix = pymupdf.Pixmap(doc, image[0])
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def detail(picture):
    gray = picture.convert("L")
    edges = np.asarray(gray, float) - np.asarray(gray.filter(ImageFilter.GaussianBlur(2)))
    centered = edges - edges.mean()
    return centered / np.sqrt((centered ** 2).sum())


liu = figure("PMC3851855", "a35634118fb647e51fd5de0498a309086bb081ab4fb774e2dca402c53a2a2aa2")
sun = figure("PMC3998010", "24119e5c7729b04316cc0c027a02aad06b5b6605111d8a28032671a437ad326c")

liu.crop((745, 0, 1392, 585)).save("liu-labels.png")
sun.crop((486, 395, 974, 817)).save("sun-labels.png")


def compare(name, box, x, y, width, height, adjacent):
    a = liu.crop(box)
    a.save("liu" + name + ".png")

    def aligned(dx, dy):
        return sun.resize(a.size, Image.Resampling.BICUBIC,
                          box=(x + dx, y + dy, x + width + dx, y + height + dy))

    b = aligned(0, 0)
    b.save("sun" + name + ".png")
    print("Aligned", (detail(a) * detail(b)).sum())
    for dx, dy in [(10, 0), (-10, 0), (0, 10), (0, -10)]:
        print("Shift in Sun pixels", dx, dy, (detail(a) * detail(aligned(dx, dy))).sum())
    print("Adjacent panel", (detail(a) * detail(aligned(adjacent, 0))).sum())


print("Migration")
compare("", (1098, 105, 1372, 322), 514.1875, 444, 214.5, 170.125, 236)
print("Invasion")
compare("-invasion", (796, 354, 906, 452), 873.25, 719.8125, 86.1875, 76.5, -236)
