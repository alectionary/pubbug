import hashlib
import statistics
import sys
import urllib.request
from pathlib import Path
import xlrd

url = 'https://osf.io/download/wph5v/'
data = Path(sys.argv[1]).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(url,timeout=35).read()
if hashlib.sha256(data).hexdigest() != 'f4dbc07fe8093237ddbc743ad760750eb2547cbfee440ca470ead8c754d7554e':
    raise ValueError('Different insurance workbook version')
book = xlrd.open_workbook(file_contents=data, formatting_info=True)
sheet = book.sheet_by_name('Data')
rows = [sheet.row_values(i) for i in range(1,sheet.nrows)]
assert all(r[11]-r[10]==r[12] for r in rows)
for subset in [rows,[r for r in rows if r[17]==1]]:
    means = {}
    for group in ['Sign Top','Sign Bottom']:
        selected = [r for r in subset if r[0]==group]
        means[group] = [statistics.mean(r[k] for r in selected) for k in [10,11,12]]
        print(group,len(selected),'previous, updated, change',means[group])
    print('First minus last', [x-y for x,y in zip(means['Sign Top'],means['Sign Bottom'])])
deltas = [r[3]-r[2] for r in rows]
print('First vehicle, min and max',min(deltas),max(deltas))
print('Counts in 10000-mile bins', [sum(lo<=v<lo+10000 for v in deltas) for lo in range(0,50000,10000)])
for column in [2,3]:
    print(sheet.cell_value(0,column),'multiples of 1000',sum(r[column]%1000==0 for r in rows))
fonts = [book.font_list[book.xf_list[sheet.cell_xf_index(i,2)].font_index].name for i in range(1,sheet.nrows)]
cars = [(f,r[j],r[j+1]) for f,r in zip(fonts,rows) for j in (2,4,6,8) if r[j]!='' and r[j+1]!='']
print('Vehicles, range of changes',len(cars),min(y-x for f,x,y in cars),max(y-x for f,x,y in cars))
print('First vehicle in last bin',sum(45000<=d<50000 for d in deltas))
print('Updated multiples of 1000',sum(y%1000==0 for f,x,y in cars))
groups = []
for font in ['Calibri','Cambria']:
    selected = [r[2:10:2] for f,r in zip(fonts,rows) if f==font]
    groups.append(selected)
    prev = [x for f,x,y in cars if f==font]
    print(font,len(selected),len(prev),sum(x%1000==0 for x in prev))
a,b = groups
gaps = [v-u for u,v in zip(sorted(x[0] for x in a),sorted(x[0] for x in b))]
print('Ranked first-vehicle gaps',len(gaps),min(gaps),max(gaps))
a,b = [[x for x in group if '' not in x] for group in groups]
print('Four-car matches',sum(any(all(0<=v-u<=1000 for u,v in zip(x,y)) for y in b) for x in a),'of',len(a))
