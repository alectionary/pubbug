import csv, hashlib, json, random, sys, zipfile
from collections import Counter, defaultdict
from pathlib import Path

def tables(data):
    if data[:2] != b'\xff\xd8':
        return None
    offset = 2
    result = {}
    while data[offset:offset+2] != b'\xff\xda':
        assert data[offset] == 255
        marker = data[offset+1]
        end = offset + 2 + int.from_bytes(data[offset+2:offset+4], 'big')
        if marker == 219:
            i = offset + 4
            while i < end:
                size = 1 + (data[i] >> 4)
                result[data[i] & 15] = tuple(int.from_bytes(data[j:j+size],'big') for j in range(i+1,i+1+64*size,size))
                i += 1 + 64 * size
            assert i == end
        offset = end
    assert result
    return tuple(sorted(result.items()))

base = Path(sys.argv[1])
tree = json.loads((base/'tree.json').read_text())
assert tree['sha']=='6a4242344473ccb5ed0d2148d8c7bfb1691e4ed8' and not tree['truncated']
blobs = {r['path']:r['sha'] for r in tree['tree']}
def blob(b):
    return hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest()
assert blob((base/'metadata.csv').read_bytes()) == blobs['metadata.csv']
patients = defaultdict(set)
for row in csv.DictReader((base/'metadata.csv').open()):
    if row['patientid'].strip():
        patients[blobs.get(row['folder']+'/'+row['filename'])].add(row['patientid'])
rows = defaultdict(list)
print('zip sha256',hashlib.sha256((base/'full.zip').read_bytes()).hexdigest())
with zipfile.ZipFile(base/'full.zip') as archive:
    for member in archive.infolist():
        if member.is_dir():
            continue
        _,split,label,name = member.filename.split('/')
        data = archive.read(member)
        rows[split].append((label,tables(data),blob(data)))
for split,items in rows.items():
    print(split,Counter(y for y,t,b in items))
    for label in ('bacterial','covid'):
        subset = [(t,b) for y,t,b in items if y==label]
        print(label,'no tables',sum(t is None for t,b in subset),'distinct signatures',len(set(t for t,b in subset)),'patient mapping multiplicity',Counter(len(patients[b]) for t,b in subset))
train,test = rows['train'],rows['test']
def classify(signatures):
    return Counter((y,'bacterial' if t in signatures else 'covid') for y,t,b in test)
print('train bacterial signatures',classify({t for y,t,b in train if y=='bacterial'}))
print('JPEG format alone',Counter((y,'bacterial' if t else 'covid') for y,t,b in test))
print('JPEG only',Counter((y,'bacterial' if t in {s for label,s,_ in train if label=='bacterial'} else 'covid') for y,t,b in test if t))
rng = random.Random(37)
labels = [y for y,t,b in test]
pred = [t in {s for y,s,b in train if y=='bacterial'} for _,t,_ in test]
scores = []
for _ in range(1000):
    rng.shuffle(labels)
    scores.append(sum((y=='bacterial')==p for y,p in zip(labels,pred)))
print('shuffled test labels, mean and maximum correct',sum(scores)/len(scores),max(scores))
def mapped(items):
    return [next(iter(patients[b])) for y,t,b in items if y=='covid' and len(patients[b])==1]
a,c = mapped(train),mapped(test)
print('unique patients train/test/shared',len(set(a)),len(set(c)),len(set(a)&set(c)))
print('shared patient images train/test',sum(x in set(c) for x in a),sum(x in set(a) for x in c))
print('shared exact blobs',len({b for y,t,b in train}&{b for y,t,b in test}))
