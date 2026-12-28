"""Run with Python 3, openpyxl and SciPy. Published inputs are transcribed except for the downloads checked below."""

from collections import Counter
from hashlib import sha256
from io import BytesIO
from itertools import combinations
from math import exp, log, sqrt
from urllib.request import urlopen
from xml.etree import ElementTree

from openpyxl import load_workbook
from scipy.stats import nct, t


def download(path, digest):
    with urlopen("https://pmc-oa-opendata.s3.amazonaws.com/" + path, timeout=60) as response:
        data = response.read()
    if sha256(data).hexdigest() != digest:
        raise ValueError("Check updated source " + path)
    return BytesIO(data)


def power(n, d, sides=2):
    df = 2 * n - 2
    delta = d * sqrt(n / 2)
    critical = t.isf(.05 / sides, df)
    return nct.sf(critical, df, delta) + (nct.cdf(-critical, df, delta) if sides == 2 else 0)


for doi, n, final, d in [
    ("10.1186/s13018-025-05572-y", 82, 82, .4),
    ("10.1371/journal.pone.0318963", 40, 45, .5),
    ("10.3389/fbioe.2026.1762965", 36, 43, .6),
]:
    print(doi, "two-sided at planned and final sizes", power(n, d), power(final, d))
    print("one-sided at plan", power(n, d, 1), "per arm for 80% two-sided", next(i for i in range(2, 500) if power(i, d) >= .8))

print("10.1371/journal.pone.0337523 Tables 3 and 4")
print("Carriers", 57 + 25 + 84 + 10, "vs", 167, "noncarriers", 42 + 32, "vs", 83)
print("A allele percentages", 100 * (57 + 2 * 25) / 248, 100 * (84 + 2 * 10) / 252)

print("10.1371/journal.pone.0344656 section 2.1 and equation 2")
for a, b, w in [(1, 10, .7), (5, 10, .5), (20, 5, .7)]:
    print("Upper bound", w * a + (1 - w) * b, "example at k = 0.1", -log(w * exp(-.1 * a) + (1 - w) * exp(-.1 * b)) / .1)

print("10.1371/journal.pone.0318963 Table 7")
for e in [0, -.05, .05]:
    print("Absolute d", (85.7 - 73.4 + 2 * e) / sqrt(((8.9 - e)**2 + (6.2 - e)**2) / 2))

r = .44
print("10.3389/fbioe.2026.1762965 Table 4 two-sided p for 86 pairs", 2 * t.sf(r * sqrt(84 / (1 - r*r)), 84))

print("10.1371/journal.pone.0323457 Table 1")
print("Sample SD bound at lowest rounded mean", sqrt(30 / 29 * (24 - 23.55) * (23.55 - 18)))

print("10.7717/peerj.21449 Table 2")
book = load_workbook(download("PMC13282942.1/peerj-14-21449-s001.xlsx", "190de00342be26ff97d99df6adb6dc2e7a498d44d1aaaa9b391bf012eae2bd1b"), read_only=True, data_only=True)
header, *rows = book.active.values
for name in ["Smoking", "Symptoms"]:
    for stage, total, target in [("Early stage", 245, 112), ("Advanced stage", 174, 92)]:
        counts = Counter(row[header.index(name)] for row in rows if row[header.index("Stage")] == stage)
        if sum(counts.values()) != total:
            raise ValueError(stage)
        possible = {sum(group) for k in range(len(counts) + 1) for group in combinations(counts.values(), k)}
        print(name, stage, dict(counts), "can reach", target, target in possible, sorted(possible))

print("10.1021/acs.jproteome.4c00522 Table 2 and Table S3")
article = ElementTree.parse(download("PMC11385702.1/PMC11385702.1.xml", "f8ebd6b19a0d499328853433a59a39276029a66438c3c9231618327fabb02cad"))
table = article.find(".//table-wrap[@id='tbl2']")
book = load_workbook(download("PMC11385702.1/pr4c00522_si_003.xlsx", "0f9d6b2072441ddf9b0edad37ebed230c6adfc72a6005a95c5c42b3a9d2c382b"), read_only=True, data_only=True)
header, *rows = book.active.values
sheet = {row[0]: dict(zip(header[1:], row[1:])) for row in rows}
labels = {"Age": "age", "CRP": "CRP", "LDL-C": "LDL", "TG": "TG", "Albumin": "Alb", "eGFR": "eGFR", "LVEF": "LVEF", "Heart rate": "heart rate"}
pairs = {}
for tr in table.iter("tr"):
    cells = [" ".join("".join(c.itertext()).split()) for c in tr]
    if "SPP1" in cells or "CSTB" in cells:
        proteins = list(filter(None, cells))
        continue
    label = cells[0].split("(")[0].strip()
    if label not in labels:
        continue
    for j, protein in enumerate(proteins):
        if protein == "BNP":
            continue
        printed = float(cells[1 + 2*j].replace("–", "-"))
        value = sheet[protein][labels[label]]
        pairs[protein, label] = (printed, value)
        print(protein, label, printed, value)
if len(pairs) != 96:
    raise ValueError("Check table layout")
for omit in [False, True]:
    selected = [v for (_, label), v in pairs.items() if not omit or label != "LDL-C"]
    print(len(selected), "pairs, matches", sum(a == round(b, 3) for a,b in selected),
          "same sign", sum(a*b > 0 for a,b in selected),
          "crossing 0.3 in magnitude", sum((abs(a) > .3) != (abs(b) > .3) for a,b in selected))
