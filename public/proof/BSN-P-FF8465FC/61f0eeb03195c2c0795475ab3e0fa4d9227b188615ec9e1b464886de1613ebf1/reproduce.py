from hashlib import sha256
from io import BytesIO
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

url = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC13714815.1/SupplementaryFile5.xlsx'
with urlopen(url, timeout=60) as response:
    payload = response.read()
if sha256(payload).hexdigest() != '9535d5700d51b48b85cab4d006e067d490245dbdb1c31745369d81990c97b0d3':
    raise ValueError('The source has changed.')
book = ZipFile(BytesIO(payload))
labels = [''.join(item.itertext()) for item in ET.fromstring(book.read('xl/sharedStrings.xml'))]
sheet = ET.fromstring(book.read('xl/worksheets/sheet1.xml'))
records = []
for row in sheet.findall('.//{*}row'):
    if row.get('r') == '1':
        continue
    a, b, c = row.findall('{*}c')
    name = labels[int(a.findtext('{*}v'))]
    effect, adjusted_p = float(b.findtext('{*}v')), float(c.findtext('{*}v'))
    records.append((name, effect, adjusted_p))
    for cell in (b, c):
        formula = cell.findtext('{*}f') or ''
        if 'RAND()' in formula:
            print(cell.get('r'), name, formula, effect, adjusted_p)
hits = [(name, x) for name, x, p in records if abs(x) > 0.585 and p < 0.05]
print('Rows', len(records), 'unique names', len({name for name, x, p in records}))
print('Above cutoff', sum(x > 0 for name, x in hits))
print('Below cutoff', sum(x < 0 for name, x in hits))
print('Distinct passing names', len({name for name, x in hits}))
print('Below -0.585 before any P filter', sum(x < -0.585 for name, x, p in records))
