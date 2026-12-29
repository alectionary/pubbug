from hashlib import sha256
from math import sqrt
from urllib.request import urlopen
from xml.etree import ElementTree as ET

url = "https://pmc-oa-opendata.s3.amazonaws.com/PMC11303401.1/PMC11303401.1.xml"
expected_sha256 = "e895bb411cc9cd7bc956d181d91d1bea6872ac4413792075ec9c5a42c43c899a"

with urlopen(url, timeout=45) as response:
    raw = response.read()
if sha256(raw).hexdigest() != expected_sha256:
    raise ValueError("The archived PMC XML has changed")

root = ET.fromstring(raw)


def clean_text(node):
    return " ".join("".join(node.itertext()).split())


def clean_model(cell):
    parts = []
    if cell.text:
        parts.append(cell.text)
    for child in cell:
        if child.tag != "sup":
            parts.append("".join(child.itertext()))
        if child.tail:
            parts.append(child.tail)
    return " ".join("".join(parts).split())


rows = []
for tid in ("Tab1", "Tab2"):
    cur_ptm = None
    for tw in root.iter("table-wrap"):
        if tw.attrib.get("id") != tid:
            continue
        for tr in tw.findall(".//tbody/tr"):
            cells = list(tr)
            offset = 1 if len(cells) == 6 else 0
            if offset == 1:
                cur_ptm = clean_text(cells[0])
            name = clean_model(cells[offset])
            vals = cells[offset + 1 :]
            texts = [clean_text(c) for c in vals]
            bold_f1 = vals[1].find(".//bold") is not None
            try:
                mcc, f1, p, r = float(texts[0]), float(texts[1]), float(texts[2]), float(texts[3])
            except ValueError:
                continue
            rows.append((tid, cur_ptm, name, mcc, f1, p, r, bold_f1))

f1_fail = [r for r in rows if abs(r[4] - 2 * r[5] * r[6] / (r[5] + r[6])) > 0.50]
t1_fail = [r for r in f1_fail if r[0] == "Tab1"]
t2_fail = [r for r in f1_fail if r[0] == "Tab2"]
outside_hi = [r for r in rows if r[4] - 0.005 > max(r[5], r[6]) + 0.005]
outside_lo = [r for r in rows if r[4] + 0.005 < min(r[5], r[6]) - 0.005]
mcc_fail = [r for r in rows if (r[3] - 0.005) > sqrt((r[5] + 0.005) * (r[6] + 0.005))]
ptmgpt2_t2_clean = [
    r for r in rows if r[0] == "Tab2" and "PTMGPT2" in r[2] and abs(r[4] - 2 * r[5] * r[6] / (r[5] + r[6])) <= 0.05
]

groups = {}
for r in rows:
    if r[0] == "Tab2":
        groups.setdefault(r[1], []).append(r)

flips = []
for ptm, grp in groups.items():
    pub_w = max(grp, key=lambda x: (x[7], x[4]))
    rec_w = max(grp, key=lambda x: 2 * x[5] * x[6] / (x[5] + x[6]))
    if pub_w[2] != rec_w[2]:
        flips.append((ptm, pub_w[2], pub_w[4], rec_w[2], 2 * rec_w[5] * rec_w[6] / (rec_w[5] + rec_w[6])))

pro = [r for r in rows if r[1] == "Proline Hydroxylation (P)" and r[2] == "CapsNet"][0]
lys = [r for r in rows if r[1] == "Lysine Hydroxylation (K)" and r[2] == "CapsNet"][0]
capsnet_diff = tuple(round(lys[i] - pro[i], 2) for i in (3, 4, 5, 6))

print(f"Verified PMC11303401.1.xml SHA-256: {expected_sha256}")
print(f"Numeric rows: {len(rows)} (Tab1=8, Tab2=66)")
print(f"F1 violations (>0.50 pts): {len(f1_fail)}/{len(rows)} (Tab1={len(t1_fail)}/8, Tab2={len(t2_fail)}/66)")
print(f"F1 outside [min(P,R), max(P,R)]: {len(outside_hi) + len(outside_lo)} ({len(outside_hi)} above, {len(outside_lo)} below)")
print(f"MCC > sqrt(P*R) unconditionally: {len(mcc_fail)}")
for r in mcc_fail:
    ceil = sqrt(r[5] * r[6])
    print(f"  {r[0]} | {r[1]} | {r[2]}: MCC={r[3]:.2f} > sqrt(P*R)={ceil:.2f} (+{r[3] - ceil:.2f})")
print(f"Tab2 bolded F1 winner flips: {len(flips)}/{len(groups)}")
for ptm, pw, pf, rw, rf in flips:
    print(f"  {ptm}: printed {pw} ({pf:.2f}) vs recomputed {rw} ({rf:.2f})")
print(f"CapsNet Lysine - Proline shift (MCC, F1, P, R): {capsnet_diff}")
print(f"Clean PTMGPT2 rows in Tab2 (<=0.05 pts): {len(ptmgpt2_t2_clean)}/19")

assert len(rows) == 74
assert len(f1_fail) == 35 and len(t1_fail) == 4 and len(t2_fail) == 31
assert len(outside_hi) == 4 and len(outside_lo) == 7
assert len(mcc_fail) == 7
assert len(flips) == 5
assert capsnet_diff == (-20.0, -20.0, -20.0, 0.0)
assert len(ptmgpt2_t2_clean) == 18
