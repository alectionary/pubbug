import re,sys,hashlib,urllib.request,xml.etree.ElementTree as ET
from pathlib import Path
from decimal import Decimal as D

hashes = {'PMC12135016.1.xml': '5a94b5a1e4da54c7c02ec2e473a554c62865b19046ac747ac8546b7917da2b92', 'PMC12146881.1.xml': '79845a901c99c08cb491885a15bf7885b59cdfa0a089c7fc56f1e9797adb943c', 'PMC12256702.1.xml': '81effa909b3fe833929c87ec03ca29257b475c2799a8d8dcae94421b524fe2b5', 'PMC13036842.1.xml': '884cd099b9e2c09a4678472a2316a90f66e486c1b464cc544e7ac5bbab6d50bd', '2022.pdf': '2d676d1f335a69ebfe6bcfc8344c19042ab8a44991edda0d51680714159b919d', '2024.pdf': 'd68426791f7e849e8c5bffeef0d366572b1495e910e499a5637e80ad375e3635'}
sources = {
    'PMC13036842':'2021',
    'PMC12135016':'2023',
    'PMC12146881':'2024',
    'PMC12256702':'2025'
}
def text(e):
    return ' '.join(''.join(e.itertext()).split())
def number(cell):
    return D(cell.split('(')[0].replace('−','-').replace('%','').replace(' ',''))
def bounds(value):
    half = D(5).scaleb(value.as_tuple().exponent-1)
    return value-half, value+half
def check(data):
    doc=ET.fromstring(data)
    table,=[t for t in doc.iter('table-wrap') if t.find('label') is not None and text(t.find('label')).replace('–','-').strip('.')=='Table 2-4']
    print(text(table.find('caption')))
    out=[]
    triplets=[]
    for tr in table.iter('tr'):
        cells=list(map(text,tr))
        if len(cells)!=11 or not cells[2].isdigit():
            continue
        if not cells[3] or not cells[5]:
            out.append((cells[0],int(cells[2]),number(cells[4]),number(cells[4]),False,None))
            continue
        triplets.append(''.join(cells[3:6]).replace(' ','').replace('−','-'))
        base,total,change=map(number,cells[3:6])
        low,high=bounds(base)
        lo,hi=bounds(change)
        lower,upper=low*(1+lo/100),high*(1+hi/100)
        t0,t1=bounds(total)
        mismatch=upper<t0 or lower>t1
        interval=re.search(r'\(([\d .]+)\s*to\s*([\d .]+)\)',cells[4])
        outside=None
        if interval:
            a,b=(D(x.replace(' ','')) for x in interval.groups())
            outside=not a<=total<=b
        out.append((cells[0],int(cells[2]),total,base*(1+change/100),mismatch,outside))
        if mismatch or outside:
            print(cells[0], 'rank',cells[2],'printed',total,'implied range',lower,upper,'outside interval',outside)
    assert len(out)==20,len(out)
    print('Rows with both years',len(triplets))
    print('Totals inconsistent after rounding:',sum(r[4] for r in out))
    print('Rank mismatches using printed totals:',sum(i!=r[1] for i,r in enumerate(sorted(out,key=lambda r:-r[2]),1)))
    print('Rank mismatches using implied totals:',sum(i!=r[1] for i,r in enumerate(sorted(out,key=lambda r:-r[3]),1)))
    return triplets

ref = {}
for pmc,year in sources.items():
    name=pmc+'.1.xml'
    url='https://pmc-oa-opendata.s3.amazonaws.com/'+pmc+'.1/'+name
    data=(Path(sys.argv[1])/name).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(url,timeout=45).read()
    print(year,url,hashlib.sha256(data).hexdigest())
    if hashlib.sha256(data).hexdigest()!=hashes[name]:
        raise ValueError('Different source version: '+name)
    ref[year]=check(data)

import pymupdf
for year,url,page,reference in [
    ('2022','https://cdn.reachmd.com/uploads/ascvd_site/resource_page/aha_heart_disease_and_stroke_statistics%E2%80%942022_update.pdf',30,'2021'),
    ('2024','https://www.heart.org/en/-/media/Files/Professional/Quality-Improvement/Get-With-the-Guidelines/Get-With-The-Guidelines-AFIB/AFib-Month/2024-AHA-Statistical-Update.pdf',36,'2024')
]:
    name=year+'.pdf'
    data=(Path(sys.argv[1])/name).read_bytes() if len(sys.argv)>1 else urllib.request.urlopen(urllib.request.Request(url,headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read()
    if hashlib.sha256(data).hexdigest()!=hashes[name]:
        raise ValueError('Different source version: '+name)
    with pymupdf.open(stream=data,filetype='pdf') as doc:
        body=''.join(''.join(doc[i].get_text().split()) for i in [page-1,page]).replace('−','-')
        print(year,'PDF matching triplets with uncertainty intervals',sum(key in body for key in ref[reference]),'of',len(ref[reference]))
