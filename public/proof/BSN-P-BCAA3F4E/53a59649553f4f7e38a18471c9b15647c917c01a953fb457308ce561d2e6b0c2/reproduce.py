from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates
import pymupdf
from hashlib import sha256
import sys
data=Path(sys.argv[1]).read_bytes()
if sha256(data).hexdigest() != 'c1f91f8b225dac54670a4d88e4c11bad1e2d11b1db688994b63ad3a8796d8670':
 raise SystemExit('PDF differs from the archived PMC7112336.1 version')
doc=pymupdf.open(stream=data,filetype='pdf')
def pixels(i):
 p=pymupdf.Pixmap(doc,i)
 print(p.width,p.height,p.n)
 return np.frombuffer(p.samples,dtype=np.uint8).reshape(p.height,p.width,p.n).mean(axis=2)
a,b=map(pixels,[363,368])
y,x=np.mgrid[543:643,871:1093]
for dy in [0,10,180]:
 v=map_coordinates(b,[554.100+.799037*(y-543)+dy,844.823+.785325*(x-865)],order=1)
 print({0:"Aligned",10:"Down ten pixels",180:"Adjacent knockout"}[dy],np.corrcoef(a[y,x].ravel(),v.ravel())[0,1])
