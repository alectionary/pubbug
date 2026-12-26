from hashlib import sha256
from io import BytesIO
from urllib.request import urlopen
from zipfile import ZipFile
import numpy as np

url = 'https://pmc-oa-opendata.s3.amazonaws.com/PMC11327253.1/41467_2024_51406_MOESM3_ESM.zip'
with urlopen(url, timeout=90) as response:
    payload = response.read()
if sha256(payload).hexdigest() != '50f5e6ef50b93074e2c1f2ecef239d2b9535af2746e8b05ef6cd549481ed7949':
    raise ValueError('The source has changed.')
book = ZipFile(BytesIO(payload))
rng = np.random.RandomState(1)
control = np.random.RandomState(2)
means = []
for k, (shape, scale) in enumerate([(2.5, .03), (2.1, .02), (2, .02), (1.8, .02)], 2):
    name = f'Figures_data/Fig. 3 data/Fig3b-normalized-spectral-difference-{k}-{k}.txt'
    x = np.loadtxt(BytesIO(book.read(name))).ravel()
    if len(x) != 154:
        raise ValueError(name)
    err = abs(x - rng.gamma(shape, scale, len(x)))
    other = abs(x - control.gamma(shape, scale, len(x)))
    print(k, 'by', k, 'mean', x.mean(), 'within 1e-14', int(sum(err < 1e-14)),
          'max difference', max(err), 'seed 2 matches', int(sum(other < 1e-14)))
    means.append(x.mean())
for k in range(3):
    change = (means[k] - means[k+1]) / ((k+3)**2 - (k+2)**2)
    print('Decrease per additional encoder', change)
