from pathlib import Path
import numpy as np
import openpyxl
import pymupdf
from scipy.optimize import least_squares

from hashlib import sha256
from urllib.request import urlopen
root = Path.cwd()
for name,url,checksum in [('published.pdf','https://www.nature.com/articles/s41586-026-11141-y.pdf','505f2235df78221bc35685acf8ffd73c2ffde7b1de6a12a373fb0d5319aa163e'),('41586_2026_11141_MOESM5_ESM.xlsx','https://static-content.springer.com/esm/art%3A10.1038%2Fs41586-026-11141-y/MediaObjects/41586_2026_11141_MOESM5_ESM.xlsx','7222e9f42d5f8d90757a3c095fcc7f544cae158642370b46d178be0025e865e8')]:
    target = root / name
    if not target.exists():
        target.write_bytes(urlopen(url,timeout=60).read())
    if sha256(target.read_bytes()).hexdigest()!=checksum:
        raise ValueError('Different source version: '+name)
pdf = pymupdf.open(root / 'published.pdf')
drawings = pdf[4].get_drawings()
book = openpyxl.load_workbook(root / '41586_2026_11141_MOESM5_ESM.xlsx', data_only=True)
for panel, col, path in [('a',0,224),('a',4,220),('a',8,222),('c',0,5),('c',4,6)]:
    rows = list(book['Fig 3'+panel].values)
    a,b,z = np.array([r[col:col+3] for r in rows[2:] if r[col+2] is not None],float).T
    q = (b-a)*627.5095
    print(panel,rows[0][col],len(z),'paired',np.isfinite(q).sum(),'below 130 listed / paired',sum(z<130),sum(q<130))
    for k in np.flatnonzero(~np.isclose(q,z,rtol=0,atol=1e-6)):
        print('row',k+3,'listed, computed, gap',z[k],q[k],z[k]-q[k])
    print("Means, listed and paired",z.mean(),np.nanmean(q),"below 100",sum(z<100),sum(q<100))
    paired=q[np.isfinite(q)]
    q = np.where(np.isnan(q),z,q)
    points = np.array([tuple(item[-1]) for item in drawings[path]['items']])
    x,y = np.unique(points,axis=0).T
    keep = y < (185.958 if panel=='a' else 182.218)
    x,y=x[keep],y[keep]
    start = [12.61,.7199,185.96,4763.6] if panel=='a' else [418.09,.52606,182.22,5131.2]
    for name,v in [('listed',z),('recomputed retaining unpaired',q),('negative control +10 to first',z+10*(np.arange(len(z))==0))]+([("paired only",paired)] if len(paired)<len(z) else []):
        h=.6*v.std(ddof=1)*len(v)**(-.2)
        def residual(par):
            origin,scale,base,height=par
            delta = (((x-origin)/scale)[:,None]-v)/h
            return base-height*np.exp(-.5*delta**2).mean(axis=1)/(np.sqrt(2*np.pi)*h)-y
        fit=least_squares(residual,start)
        print(name,'Gaussian KDE, fitted PDF origin/scale/base/height',fit.x,'h',h,'RMS points',np.mean(fit.fun**2)**.5,'max',abs(fit.fun).max())

        if panel=='c' and col==0 and name in ('listed','recomputed retaining unpaired'):
            grid=np.arange(35,95,.01)
            density=np.exp(-.5*((grid[:,None]-v)/h)**2).mean(axis=1)
            print('Local peaks between 35 and 95',grid[1:-1][(density[1:-1]>density[:-2]) & (density[1:-1]>density[2:])])
