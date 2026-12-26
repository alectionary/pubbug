from hashlib import sha256
from io import BytesIO
from math import erfc, exp, log, pi, sqrt
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile
import numpy as np

url = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC10739971.1/41467_2023_43958_MOESM4_ESM.xlsx'
with urlopen(url, timeout=90) as response:
    payload = response.read()
if sha256(payload).hexdigest() != 'd7d4c69c13a841d9e405bf62196315c38f82d9de9b529153135ba6c3f0733eea':
    raise ValueError('The source has changed.')
book = ZipFile(BytesIO(payload))
sheet = ET.fromstring(book.read('xl/worksheets/sheet44.xml'))
values = {c.get('r'): float(c.findtext('{*}v')) for c in sheet.findall('.//{*}c')
          if c.get('t', 'n') == 'n' and c.findtext('{*}v')}
width = [0.0] * 257
tail = width[255] = 3.654152885361009
density = exp(-tail**2 / 2)
area = tail * density + sqrt(pi / 2) * erfc(tail / sqrt(2))
width[256] = area / density
for j in range(254, 0, -1):
    w = width[j + 1]
    width[j] = sqrt(-2 * log(area / w + exp(-w**2 / 2)))

def draws(seed, n):
    raw = np.random.RandomState(seed).randint(2**32, size=n*2, dtype=np.uint32).tolist()
    for a, b in zip(raw[::2], raw[1::2]):
        i = (b >> 24) + 1
        z = (((a >> 3) * 2**24 + (b & 16777215)) * 2**-52 - 1) * width[i]
        if abs(z) >= width[i - 1]:
            raise ValueError('This short check covers only immediately accepted draws.')
        yield z

for row, seed, skip, center in [(5, 5489, 12, .75), (8, 12, 0, .61)]:
    z = list(draws(seed, skip + 12))[skip:]
    stored = [values[c + str(row)] for c in 'BCDEFGHIJKLM']
    replay = [center + .01 * a for a in z]
    err = [abs(a - b) for a, b in zip(stored, replay)]
    print('Row', row, 'within 1e-14', sum(d < 1e-14 for d in err), 'max error', max(err))
    print('One place offset, matches', sum(abs(a-b) < 1e-14 for a, b in zip(stored, replay[1:])))
    print('Peak in column', 'BCDEFGHIJKLM'[stored.index(max(stored))], max(stored))
