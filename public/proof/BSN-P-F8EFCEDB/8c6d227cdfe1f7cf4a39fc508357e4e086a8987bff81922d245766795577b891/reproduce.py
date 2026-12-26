from hashlib import sha256
from io import BytesIO
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile
from scipy.stats import ttest_rel
import numpy as np

url = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC13877913.1/42003_2026_10725_MOESM5_ESM.xlsx'
with urlopen(url, timeout=90) as response:
    payload = response.read()
if sha256(payload).hexdigest() != 'c880f343a218f0ab9cfae3c387803f3799a463898d3dbc391cdf1ce9dffcc1cd':
    raise ValueError('The source has changed.')
book = ZipFile(BytesIO(payload))
labels = ET.fromstring(book.read('xl/workbook.xml')).findall('.//{*}sheet')
target = next(n for n in labels if n.get('name') == 'Supplementary Table 5')
key = next(v for k, v in target.attrib.items() if k.endswith('}id'))
links = ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))
name = next(r.get('Target') for r in links if r.get('Id') == key)
path = name.lstrip('/') if name.startswith('/') else 'xl/' + name
sheet = ET.fromstring(book.read(path))
values = {c.get('r'): float(c.findtext('{*}v')) for c in sheet.findall('.//{*}c')
          if c.get('t', 'n') == 'n' and c.findtext('{*}v')}
b, c, d, e, f, g = [np.array([values[k + str(row)] for row in range(3, 130)]) for k in 'BCDEFG']
print('Negative entries', [(k, v) for k, v in values.items() if v < 0])

def replay(seed):
    normal = np.random.RandomState(seed).standard_normal(2342)
    uniform = np.random.RandomState(seed).uniform(size=2626)
    index = np.array([i for i in range(128) if i != 37])
    x = b * (0.94 - 0.10 * normal[index + 2075])
    y = c * (1 - 0.15 * normal[index + 2214])
    w = 0.4 + 0.4 * uniform[index + 2498]
    return x, (b - w*x) / (1 - w), y, (c - w*y) / (1 - w)

for seed in (42, 43):
    for col, observed, predicted in zip('DEFG', [d, e, f, g], replay(seed)):
        difference = abs(observed - predicted)
        print(seed, col, 'matches below 1e-12', np.count_nonzero(difference < 1e-12),
              'max error', np.max(difference))
for x, y in [(f, d), (g, e)]:
    print('Means', x.mean(), y.mean(), 'paired P', ttest_rel(x, y).pvalue)
keep = np.arange(len(g)) != 46 - 3
print('Omitting row 46 as a sensitivity check only', ttest_rel(g[keep], e[keep]).pvalue)
