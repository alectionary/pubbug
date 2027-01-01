import hashlib
import math
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

URL = "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-023-41943-x/MediaObjects/41467_2023_41943_MOESM3_ESM.xlsx"
EXPECTED_SHA256 = "8b21cf63bf6820e3f5695a4c620a6f151c874c4b47c9f958ef1335287f29c038"
LOCAL = Path("41467_2023_41943_MOESM3_ESM.xlsx")
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
R_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def fetch():
    if not LOCAL.exists():
        req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            LOCAL.write_bytes(resp.read())
    digest = hashlib.sha256(LOCAL.read_bytes()).hexdigest()
    assert digest == EXPECTED_SHA256, f"SHA-256 mismatch: {digest}"
    print(f"Verified SHA-256: {digest}")
    return LOCAL


def load_sheets(path, names):
    out = {}
    with zipfile.ZipFile(path) as zf:
        wb = ET.fromstring(zf.read("xl/workbook.xml"))
        rels = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rid_map = {r.attrib["Id"]: r.attrib["Target"] for r in rels}
        for sheet in wb.findall(".//m:sheet", NS):
            name = sheet.attrib["name"]
            if name not in names:
                continue
            target = rid_map[sheet.attrib[R_NS]]
            if not target.startswith("xl/"):
                target = "xl/" + target.lstrip("/")
            root = ET.fromstring(zf.read(target))
            rows = {}
            formulas = 0
            for cell in root.findall(".//m:c", NS):
                if cell.find("m:f", NS) is not None:
                    formulas += 1
                v = cell.find("m:v", NS)
                if v is None or v.text is None or cell.attrib.get("t") in ("s", "str", "b", "e"):
                    continue
                m = re.match(r"([A-Z]+)(\d+)", cell.attrib["r"])
                rows.setdefault(int(m.group(2)), {})[m.group(1)] = float(v.text)
            out[name] = (target, formulas, rows)
    return out


def corr(xs, ys):
    n = len(xs)
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((a - mx) * (b - my) for a, b in zip(xs, ys))
    dx = math.sqrt(sum((a - mx) ** 2 for a in xs))
    dy = math.sqrt(sum((b - my) ** 2 for b in ys))
    return num / (dx * dy)


def d2_corr(xs, ys):
    d2x = [xs[i + 2] - 2.0 * xs[i + 1] + xs[i] for i in range(len(xs) - 2)]
    d2y = [ys[i + 2] - 2.0 * ys[i + 1] + ys[i] for i in range(len(ys) - 2)]
    return corr(d2x, d2y)


def shared_flips(xs, ys):
    matched = 0
    total = 0
    for i in range(1, len(xs) - 1):
        a1 = xs[i] - xs[i - 1]
        a2 = xs[i + 1] - xs[i]
        b1 = ys[i] - ys[i - 1]
        b2 = ys[i + 1] - ys[i]
        if (a1 > 0.0 and a2 < 0.0) or (a1 < 0.0 and a2 > 0.0):
            total += 1
            if (a1 > 0.0 and a2 < 0.0 and b1 > 0.0 and b2 < 0.0) or (a1 < 0.0 and a2 > 0.0 and b1 < 0.0 and b2 > 0.0):
                matched += 1
    return matched, total


def main():
    path = fetch()
    sheets = load_sheets(path, {"Figure 4d", "Figure 5a", "Figure 5b"})

    tgt4d, f4d, s4d = sheets["Figure 4d"]
    rows4d = [r for r in sorted(s4d) if "A" in s4d[r]]
    A = [s4d[r]["A"] for r in rows4d]
    B = [s4d[r]["B"] for r in rows4d]
    C = [s4d[r]["C"] for r in rows4d]
    D = [s4d[r]["D"] for r in rows4d]
    E = [s4d[r]["E"] for r in rows4d]
    F = [s4d[r]["F"] for r in rows4d]
    G = [s4d[r]["G"] for r in rows4d]
    H = [s4d[r]["H"] for r in rows4d]
    err_in_z = max(abs(c - 1.2 * a) for a, c in zip(A, C))
    err_in_zi = max(abs(d - 1.2 * b) for b, d in zip(B, D))
    err_sn_z = max(abs(e - (C[0] + (25.0 / 19.0) * (c - C[0]))) for c, e in zip(C, E))
    err_sn_zi = max(abs(f - (25.0 / 19.0) * d) for d, f in zip(D, F))
    assert f4d == 0 and len(rows4d) == 38
    assert err_in_z <= 5e-6 and err_in_zi <= 1e-5
    assert err_sn_z <= 1e-12 and err_sn_zi <= 1e-5
    print(f"Figure 4d ({tgt4d}): n={len(rows4d)} points")
    print(f"  In2S3 vs 1.20*Cu2S: max|dZ'|={err_in_z:.2e} ohm, max|dZ''|={err_in_zi:.2e} ohm")
    print(f"  SnS2 vs (25/19)*In2S3 (anchored at {C[0]}): max|dZ'|={err_sn_z:.2e} ohm, max|dZ''|={err_sn_zi:.2e} ohm")
    print(f"  CuInSnS4-180 control: d2_corr(Z')={d2_corr(A, G):.3f}, d2_corr(Z'')={d2_corr(B, H):.3f}")

    tgt5a, f5a, s5a = sheets["Figure 5a"]
    rows5a = [r for r in sorted(s5a) if "A" in s5a[r]]
    wn = [s5a[r]["A"] for r in rows5a]
    co2 = [s5a[r]["D"] for r in rows5a]
    h2o = [s5a[r]["F"] for r in rows5a]
    t20 = [s5a[r]["H"] for r in rows5a]
    n = len(co2)
    mx = sum(co2) / n
    my = sum(h2o) / n
    slope = sum((x - mx) * (y - my) for x, y in zip(co2, h2o)) / sum((x - mx) ** 2 for x in co2)
    intercept = my - slope * mx
    max_res = max(abs(y - (slope * x + intercept)) for x, y in zip(co2, h2o))
    flips_df = shared_flips(co2, h2o)
    flips_dh = shared_flips(co2, t20)
    idx1627 = min(range(n), key=lambda i: abs(wn[i] - 1627.0))
    assert f5a == 0 and n == 2075
    assert abs(slope - 1.21) < 1e-5 and max_res < 2e-5
    print(f"Figure 5a ({tgt5a}): n={n} wavenumbers ({wn[0]:.3f} to {wn[-1]:.3f} cm^-1)")
    print(f"  +50 uL H2O vs +100 mL CO2: slope={slope:.7f}, max_res={max_res:.2e}, d2_corr={d2_corr(co2, h2o):.6f}, flips={flips_df[0]}/{flips_df[1]}")
    print(f"  At {wn[idx1627]:.3f} cm^-1: CO2={co2[idx1627]:.5f}, H2O={h2o[idx1627]:.5f}, ratio={h2o[idx1627] / co2[idx1627]:.7f}")
    print(f"  20 min control: d2_corr={d2_corr(co2, t20):.4f}, flips={flips_dh[0]}/{flips_dh[1]}")

    tgt5b, _, s5b = sheets["Figure 5b"]
    rows5b = [r for r in sorted(s5b) if "A" in s5b[r]]
    b_co2 = [s5b[r]["D"] for r in rows5b]
    b_h2o = [s5b[r]["F"] for r in rows5b]
    flips_5b = shared_flips(b_co2, b_h2o)
    print(f"Figure 5b control ({tgt5b}): n={len(rows5b)}, d2_corr(CO2, H2O)={d2_corr(b_co2, b_h2o):.4f}, flips={flips_5b[0]}/{flips_5b[1]}")


if __name__ == "__main__":
    main()
