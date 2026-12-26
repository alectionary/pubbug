from hashlib import sha256
from io import BytesIO
from math import sqrt, isclose
from statistics import mean, stdev
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

url = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC10276017.1/41467_2023_39387_MOESM6_ESM.zip'
with urlopen(url, timeout=90) as response:
    payload = response.read()
if sha256(payload).hexdigest() != 'ccaf749f120cf8d118b5495410f51d6e0b45e41da5ce06ad8993874f249848c4':
    raise ValueError('The archive has changed.')
data = ZipFile(BytesIO(payload)).read('Source data file/Source Data.xlsx')
book = ZipFile(BytesIO(data))

def xml(path):
    tree = ET.fromstring(book.read(path))
    for node in tree.iter():
        node.tag = node.tag.split('}')[-1]
    return tree

sheet = next(xml('xl/workbook.xml').iter('sheet'))
if sheet.get('name') != 'Figure 1':
    raise ValueError('Unexpected sheet.')
cells = {c.get('r'): c for c in xml('xl/worksheets/sheet1.xml').iter('c')}
values = {k: float(c.findtext('v')) for k, c in cells.items() if c.get('t', 'n') == 'n' and c.findtext('v')}
masters = {f.get('si'): f.text for f in (c.find('f') for c in cells.values()) if f is not None and f.get('si') and f.text}
chart = {}
for ref in xml('xl/charts/chart2.xml').iter('numRef'):
    address = ref.findtext('f').split('!')[-1].replace('$', '')
    chart[address] = [float(node.text) for node in ref.iter('v')]
for start in (45, 48):
    for col in ('T', 'U'):
        keys = [col + str(i) for i in range(start, start + 3)]
        for k in keys:
            f = cells[k].find('f')
            expr = f.text or masters[f.get('si')]
            if 'NORMINV(RAND()' not in expr:
                raise ValueError(k)
            print(k, expr, values[k])
        if chart[keys[0] + ':' + keys[-1]] != [values[k] for k in keys]:
            raise ValueError('Chart cache mismatch')
for col, bar in [('T', 'B'), ('U', 'C')]:
    nums = [values[col + str(i)] for i in range(48, 51)]
    print(col, 'dot mean', mean(nums), 'fixed bar', values[bar + '34'])
    if values[bar + '34'] != chart[bar + '28:' + bar + '34'][-1]:
        raise ValueError('Bar cache mismatch')
diff = [values['T' + str(i)] - values['U' + str(i)] for i in range(48, 51)]
t = mean(diff) * sqrt(3) / stdev(diff)
p = 1 - abs(t) / sqrt(t*t + 2)
print('AB49', cells['AB49'].findtext('f'), values['AB49'], 'recomputed', p)
if not isclose(p, values['AB49'], abs_tol=1e-12):
    raise ValueError('Stored and computed P differ.')
print('Compare position seven with the ns label on page 3, Figure 1f. The printed dots are a separate record.')
