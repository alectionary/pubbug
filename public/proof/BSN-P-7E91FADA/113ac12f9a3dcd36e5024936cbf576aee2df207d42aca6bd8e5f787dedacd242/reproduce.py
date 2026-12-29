import hashlib
import math
import re
import urllib.request
import xml.etree.ElementTree as ET

SOURCES = {
    "PMC6627889.1.xml": (
        "https://pmc-oa-opendata.s3.amazonaws.com/PMC6627889.1/PMC6627889.1.xml",
        "b71c77b67669c4de2a39e431fbc1675cfeb09c147da9e5efd7c43bc2789379a0",
    ),
    "PMC8315867.1.xml": (
        "https://pmc-oa-opendata.s3.amazonaws.com/PMC8315867.1/PMC8315867.1.xml",
        "82f89177979d049ffb3e65a9c4b4cb7d0e35b2a9be0d5bf8b524e8eb01106c04",
    ),
    "PMC7830456.1.xml": (
        "https://pmc-oa-opendata.s3.amazonaws.com/PMC7830456.1/PMC7830456.1.xml",
        "79a2f376931a707a99633c87c7bc1c903f1f182ebe647f258adc0a988a2e6ae5",
    ),
}

Z975 = 1.959963984540054


def fetch_xml(name):
    url, expected = SOURCES[name]
    with urllib.request.urlopen(url, timeout=60) as resp:
        data = resp.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != expected:
        raise ValueError(f"Checksum mismatch for {name}: {digest}")
    print(f"Verified {name} {digest}")
    return ET.fromstring(data)


def table_rows(root, idx):
    tw = root.findall(".//table-wrap")[idx]
    out = []
    for tr in tw.findall(".//tr"):
        cells = [" ".join("".join(td.itertext()).split()) for td in tr]
        out.append(cells)
    return out


def chi2_2x2(a, b, c, d):
    n = a + b + c + d
    x2 = n * (a * d - b * c) ** 2 / ((a + b) * (c + d) * (a + c) * (b + d))
    return x2, math.erfc(math.sqrt(x2 / 2.0))


def parse_ci(text):
    nums = re.findall(r"\d+\.\d+", text)
    return float(nums[0]), float(nums[1])


r662 = fetch_xml("PMC6627889.1.xml")
body662 = " ".join("".join(r662.find(".//body").itertext()).split())
if "n = 72" not in body662 or "7 patients died during follow-up" not in body662:
    raise ValueError("Expected n = 72 and 7 deaths in Section 2.1")
print("PMC6627889 Section 2.1 confirmed: n = 72, 7 patients died during follow-up")

t1_rows = table_rows(r662, 0)
t1_data = []
i = 1
while i < len(t1_rows):
    if len(t1_rows[i]) >= 6 and t1_rows[i][1] == "":
        label = t1_rows[i][0]
        r1 = t1_rows[i + 1]
        r2 = t1_rows[i + 2]
        n1, a, b = int(r1[1]), int(r1[2]), int(r1[3])
        px = float(r1[4])
        pp = float(re.findall(r"\d+\.\d+", r1[5])[0])
        n2, c, d = int(r2[1]), int(r2[2]), int(r2[3])
        t1_data.append((label, n1, n2, a, b, c, d, px, pp))
        i += 3
    else:
        i += 1

matches_662 = 0
splits_662 = set()
for label, n1, n2, a, b, c, d, px, pp in t1_data:
    x2, p = chi2_2x2(a, b, c, d)
    ok = round(x2, 3) == px and round(p, 3) == pp
    matches_662 += ok
    splits_662.add((a + c, b + d))
    print(f"PMC6627889 T1 {label:22s} High/Low={a+c}/{b+d} calc={x2:.3f} (p={p:.3f}) pub={px:.3f} (p={pp:.3f}) match={ok}")
if matches_662 != 7 or len(splits_662) != 4:
    raise ValueError("Unexpected Table 1 match count")

t2_rows = table_rows(r662, 1)[2:]
props = [33 / 72, 45 / 72, 61 / 72, 49 / 72, 53 / 72, 47 / 72, 41 / 72, 43 / 72, 36 / 72]
sym_ok = p_fail = over7 = 0
max_min_d = 0.0
for row, prop in zip(t2_rows, props):
    var = row[0]
    entries = [("Uni", row[1], row[2], row[3])]
    if len(row) >= 7 and row[4]:
        entries.append(("Mul", row[4], row[5], row[6]))
    for kind, hrs, cis, ps in entries:
        hr = float(hrs)
        lb, ub = parse_ci(cis)
        g_lo = math.sqrt((lb - 0.0005) * (ub - 0.0005))
        g_hi = math.sqrt((lb + 0.0005) * (ub + 0.0005))
        sym_ok += hr + 0.0005 >= g_lo and hr - 0.0005 <= g_hi
        se = (math.log(ub) - math.log(lb)) / (2.0 * Z975)
        pw = math.erfc(abs(math.log(hr)) / se / math.sqrt(2.0))
        if "<0.001" in ps:
            p_fail += pw >= 0.001
        else:
            pv = float(re.findall(r"\d+\.\d+", ps)[0])
            p_fail += abs(pw - pv) > 0.005
        min_d = 1.0 / (prop * (1.0 - prop) * se * se)
        max_min_d = max(max_min_d, min_d)
        over7 += min_d > 7.0
        print(f"PMC6627889 T2 {kind} {var:24s} HR={hr:.3f} [{lb:.3f},{ub:.3f}] pw={pw:.4f} minD={min_d:6.1f}")
if sym_ok != 0 or p_fail != 14 or over7 != 17 or max_min_d < 2425.0:
    raise ValueError("Unexpected Table 2 verification counts")

r831 = fetch_xml("PMC8315867.1.xml")
t831 = table_rows(r831, 0)
matches_831 = 0
i = 2
while i < len(t831):
    if len(t831[i]) >= 6 and t831[i][1] == "":
        label = t831[i][0]
        r1, r2 = t831[i + 1], t831[i + 2]
        a, b = int(r1[2]), int(r1[3])
        c, d = int(r2[2]), int(r2[3])
        px, pp = float(r1[4]), float(r1[5])
        x2, p = chi2_2x2(a, b, c, d)
        ok = round(x2, 3) == px and round(p, 3) == pp
        matches_831 += ok
        print(f"PMC8315867 T1 {label:22s} High/Low={a+c}/{b+d} calc={x2:.3f} (p={p:.3f}) pub={px:.3f} match={ok}")
        i += 3
    else:
        i += 1
if matches_831 != 6:
    raise ValueError("Expected 6/6 matches in PMC8315867 Table 1")

r783 = fetch_xml("PMC7830456.1.xml")
t783_2 = table_rows(r783, 1)[2:]
ctrl_props = {"Gender": 9 / 54, "AFP": 24 / 54, "Metastasis": 26 / 54}
ctrl_sym = 0
for row in t783_2:
    var = row[0]
    for kind, hrs, cis in [("Uni", row[1], row[2]), ("Mul", row[4], row[5])]:
        hr = float(hrs)
        lb, ub = parse_ci(cis)
        g_lo = math.sqrt((lb - 0.0005) * (ub - 0.0005))
        g_hi = math.sqrt((lb + 0.0005) * (ub + 0.0005))
        if not (hr + 0.0005 >= g_lo and hr - 0.0005 <= g_hi):
            raise ValueError(f"Control failed symmetry: {var} {kind}")
        ctrl_sym += 1
        for k, prop in ctrl_props.items():
            if k in var:
                se = (math.log(ub) - math.log(lb)) / (2.0 * Z975)
                min_d = 1.0 / (prop * (1.0 - prop) * se * se)
                if min_d > 13.0:
                    raise ValueError(f"Control exceeded 13 deaths: {var} {kind}")
                print(f"PMC7830456 CTRL {kind} {k:10s} HR={hr:.3f} geom={math.sqrt(lb*ub):.3f} minD={min_d:.1f} <= 13")
if ctrl_sym != 10:
    raise ValueError("Expected 10/10 symmetric control Cox entries")
print("ALL CHECKS PASSED")
