"""Run with Python 3, NumPy, openpyxl and SciPy. Figure and table inputs are transcribed from doi:10.1371/journal.pone.0357765."""

import hashlib
import io
from itertools import combinations
from urllib.request import urlopen

import numpy as np
from openpyxl import load_workbook
from scipy.stats import f, ncf


url = "https://journals.plos.org/plosone/article/file?type=supplementary&id=10.1371/journal.pone.0357765.s001"
data = urlopen(url, timeout=60).read()
if hashlib.sha256(data).hexdigest() != "8305c60b98539d6961e81e7a1a6dccdc892dcd18f5d3f54468cb7f1d7f72a003":
    raise ValueError("Workbook changed")
rows = list(load_workbook(io.BytesIO(data), data_only=True)["Raw_Data"].values)
columns = dict(zip(rows[0], zip(*rows[1:])))
names = ["SRET_Seconds", "CKCUEST_Touches", "ASES_Score", "DASH_Score", "Pain_Intensity_NRS", "Dyskinesis"]
values = np.array([columns[name] for name in names], dtype=float)
if values.shape != (6, 110) or not np.isfinite(values).all():
    raise ValueError("Expected 110 complete rows")
printed = [.52, .48, -.43, -.36, -.41, .45, -.40, -.33, -.47, -.78, -.56, -.49, .54, .44, .58]
matrix = np.corrcoef(values)
rounded = np.corrcoef(np.rint(values))
print("Figure 1, workbook, workbook after rounding inputs to integers")
for (i, j), p in zip(combinations(range(6), 2), printed):
    print(names[i], names[j], p, matrix[i, j], rounded[i, j])
print("Fractional touches", np.count_nonzero(values[1] != np.rint(values[1])))
print("Negative pain scores at rows", np.flatnonzero(values[4] < 0) + 2)
months = np.array(columns["Months_Since_Surgery"])
print("Below 6 and above 18 months", sum(months < 6), sum(months > 18))
z = np.random.RandomState(42).standard_normal(1596 + 110)[1596:]
print("Blacklight BMI matches", sum(abs(27.30 + 3.95 * z - columns["BMI"]) < 1e-12))
print("Table 1 and weighted Table 2 means")
for name, overall, a, b in [("ASES", 75.20, 81.60, 67.80), ("DASH", 28.40, 21.70, 37.10)]:
    print(name, overall, (64 * a + 46 * b) / 110)
critical = f.isf(.05, 7, 102)
for threshold in [critical, 2.10]:
    print("Table 4 critical F, printed and calculated power", threshold, .92, ncf.sf(threshold, 7, 102, 16.50))
