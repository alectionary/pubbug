import csv
import hashlib
import io
import statistics
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

url = 'https://raw.githubusercontent.com/michaelaoash/HAP-RR-git/b9c34472da97465050780dae5a4dab9ab7c69a63/RR.csv'
data = Path(sys.argv[1]).read_bytes() if len(sys.argv) > 1 else urllib.request.urlopen(url,timeout=30).read()
if hashlib.sha256(data).hexdigest() != '6a447f35450c1ea947eeb1b2a2f60136fe946302c098fd6f2df9b03772eff786':
    raise ValueError('Different RR.csv version')
rows = list(csv.DictReader(io.StringIO(data.decode())))
for step, label in enumerate(['Reconstructed', 'Extend range', 'Use file value for New Zealand', 'Restore early observations', 'Weight country-years equally']):
    groups = defaultdict(list)
    for row in rows:
        country, year = row['Country'], int(row['Year'])
        if row['dgcat'] != 'Above 90%' or not row['dRGDP']:
            continue
        if step == 0 and country in {'Australia','Austria','Belgium','Canada','Denmark'}:
            continue
        if step < 3 and year < {'New Zealand':1950,'Australia':1951,'Canada':1951}.get(country,0):
            continue
        value = -7.9 if step < 2 and country == 'New Zealand' and year == 1951 else float(row['dRGDP'])
        groups[country].append(value)
    observations = [x for group in groups.values() for x in group]
    values = observations if step == 4 else [statistics.mean(group) for group in groups.values()]
    print(label,len(groups),'countries',len(observations),'years',f'{statistics.mean(values):+.4f}%')
for bracket in ['0-30%','30-60%','60-90%','Above 90%']:
    sample = [float(row['dRGDP']) for row in rows if row['dgcat']==bracket and row['dRGDP']]
    print(bracket,len(sample),round(statistics.mean(sample),3))
