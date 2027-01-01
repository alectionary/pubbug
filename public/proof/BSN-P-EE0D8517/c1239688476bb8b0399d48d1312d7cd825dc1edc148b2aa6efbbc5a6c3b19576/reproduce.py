import hashlib
import io
import math
import os
import sys
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}

FILES = {
    "MOESM3": {
        "name": "41565_2023_1585_MOESM3_ESM.xlsx",
        "sha256": "32067fbd89a21b4038168e45253d8507468aa8a8c5eb26fd809e98e985e0ba01",
        "urls": [
            "https://static-content.springer.com/esm/art%3A10.1038%2Fs41565-023-01585-y/MediaObjects/41565_2023_1585_MOESM3_ESM.xlsx",
            "https://pmc-oa-opendata.s3.amazonaws.com/PMC11186763.1/41565_2023_1585_MOESM3_ESM.xlsx",
        ],
    },
    "MOESM6": {
        "name": "41565_2023_1585_MOESM6_ESM.xlsx",
        "sha256": "ff3207fa30671376f3ebd95e41e8bc69c1c5a3ee4a9e66c8b4fa6d8610dfdb18",
        "urls": [
            "https://static-content.springer.com/esm/art%3A10.1038%2Fs41565-023-01585-y/MediaObjects/41565_2023_1585_MOESM6_ESM.xlsx",
            "https://pmc-oa-opendata.s3.amazonaws.com/PMC11186763.1/41565_2023_1585_MOESM6_ESM.xlsx",
        ],
    },
}


def load_bytes(spec, local_path=None):
    if local_path and os.path.isfile(local_path):
        data = open(local_path, "rb").read()
        actual = hashlib.sha256(data).hexdigest()
        assert actual == spec["sha256"], f"SHA mismatch for {spec['name']}: {actual}"
        return data
    last_err = None
    for url in spec["urls"]:
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = resp.read()
            actual = hashlib.sha256(data).hexdigest()
            assert actual == spec["sha256"], f"SHA mismatch for {spec['name']}: {actual}"
            return data
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"Download failed for {spec['name']}: {last_err}")


def read_sheet_xml(data, sheet_name):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {el.attrib["Id"]: el.attrib["Target"] for el in rels}
        for sh in wb.findall(".//m:sheet", NS):
            if sh.attrib["name"] != sheet_name:
                continue
            rid = sh.attrib["{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"]
            tgt = rmap[rid].lstrip("/")
            if not tgt.startswith("xl/"):
                tgt = "xl/" + tgt
            sroot = ET.fromstring(z.read(tgt))
            cells = {}
            formulas = []
            for cel in sroot.findall(".//m:c", NS):
                ref = cel.attrib["r"]
                fel = cel.find("m:f", NS)
                vel = cel.find("m:v", NS)
                f_txt = fel.text if fel is not None else None
                if fel is not None:
                    formulas.append((ref, f_txt, vel.text if vel is not None else None))
                val = None
                if cel.attrib.get("t") != "s" and vel is not None and vel.text is not None:
                    try:
                        val = float(vel.text)
                    except ValueError:
                        val = vel.text
                cells[ref] = val
            return cells, formulas
    raise KeyError(sheet_name)


def two_tailed_t_p(t_abs, df):
    def integrand(x):
        return (1.0 + (x * x) / df) ** (-(df + 1.0) / 2.0)

    n = 4000
    h = t_abs / n
    total = integrand(0.0) + integrand(t_abs)
    for i in range(1, n):
        total += (4.0 if i % 2 == 1 else 2.0) * integrand(i * h)
    cdf_half = (math.gamma((df + 1.0) / 2.0) / (math.sqrt(df * math.pi) * math.gamma(df / 2.0))) * (h / 3.0) * total
    return max(0.0, min(1.0, 1.0 - 2.0 * cdf_half))


def pooled_t(a, b):
    na, nb = len(a), len(b)
    ma, mb = sum(a) / na, sum(b) / nb
    ssa = sum((x - ma) ** 2 for x in a)
    ssb = sum((x - mb) ** 2 for x in b)
    df = na + nb - 2
    sp2 = (ssa + ssb) / df
    t_val = (ma - mb) / math.sqrt(sp2 * (1.0 / na + 1.0 / nb))
    p_val = two_tailed_t_p(abs(t_val), df)
    return t_val, df, p_val


def holm_sidak(pvals):
    order = sorted(range(len(pvals)), key=lambda i: pvals[i])
    m = len(pvals)
    adj = [0.0] * m
    prev = 0.0
    for rank, idx in enumerate(order):
        val = 1.0 - (1.0 - pvals[idx]) ** (m - rank)
        val = max(val, prev)
        adj[idx] = min(1.0, val)
        prev = adj[idx]
    return adj


def main():
    local_m3 = sys.argv[1] if len(sys.argv) > 1 else None
    local_m6 = sys.argv[2] if len(sys.argv) > 2 else None
    b3 = load_bytes(FILES["MOESM3"], local_m3)
    b6 = load_bytes(FILES["MOESM6"], local_m6)
    print(f"Verified SHA-256: {FILES['MOESM3']['name']} = {FILES['MOESM3']['sha256']}")
    print(f"Verified SHA-256: {FILES['MOESM6']['name']} = {FILES['MOESM6']['sha256']}")

    s4_cells, s4_formulas = read_sheet_xml(b3, "Fig_S4")
    sd_formulas = [item for item in s4_formulas if "+" in (item[1] or "") or "-" in (item[1] or "")]
    print(f"MOESM3 Fig_S4 live XML formulas: {len(s4_formulas)} total ({len(sd_formulas)} +/-SD plus F3 =92.4)")
    for ref, f_txt, cached in s4_formulas:
        print(f"  {ref}: ={f_txt}  (cached={cached})")
    assert len(s4_formulas) == 9 and len(sd_formulas) == 8

    s4b_groups = [
        ("EV2D Before", ["E13", "E14", "E15"]),
        ("EV2D After", ["F13", "F14", "F15"]),
        ("EV3D Before", ["E17", "E18", "E19"]),
        ("EV3D After", ["F17", "F18", "F19"]),
    ]
    for label, refs in s4b_groups:
        vs = sorted(s4_cells[r] for r in refs)
        rel = abs(vs[1] - (vs[0] + vs[2]) / 2.0) / ((vs[2] - vs[0]) / 2.0)
        print(f"  Fig_S4B {label}: {vs}, rel_mid={rel:.4f}")

    c3f, f3f = read_sheet_xml(b6, "Fig_3A-F")
    assert len(f3f) == 0
    rows = [4, 5, 6, 10, 11, 12, 16, 17, 18]
    groups = [
        ("EV2D", ["D", "E", "F"], False),
        ("EV2D-PC", ["G", "H", "I"], True),
        ("EV3D", ["J", "K", "L"], False),
        ("EV3D-PC", ["M", "N", "O"], True),
    ]
    corona_exact = 0
    control_exact = 0
    print("MOESM6 Fig_3A-F exact 15-16 digit midpoint triples:")
    for r in rows:
        for gname, cols, is_corona in groups:
            vals = [c3f[f"{c}{r}"] for c in cols]
            sv = sorted(vals)
            rel_mid = abs(sv[1] - (sv[0] + sv[2]) / 2.0) / ((sv[2] - sv[0]) / 2.0)
            if rel_mid < 1e-12:
                if is_corona:
                    corona_exact += 1
                else:
                    control_exact += 1
                print(f"  Row {r:2d} {gname:7s} {cols[0]}{r}:{cols[2]}{r}: vals={vals}, rel_mid={rel_mid:.2e}")
    print(f"Exact midpoint counts: corona={corona_exact}/18, non-corona control={control_exact}/18")
    assert corona_exact == 6 and control_exact == 0

    hepg2_1h = ([c3f[f"{c}6"] for c in "DEF"], [c3f[f"{c}6"] for c in "GHI"])
    hepg2_4h_3 = ([c3f[f"{c}12"] for c in "DEF"], [c3f[f"{c}12"] for c in "GHI"])
    hepg2_4h_2 = ([c3f[f"{c}12"] for c in "DEF"], [c3f["G12"], c3f["I12"]])
    hepg2_24h_3 = ([c3f[f"{c}18"] for c in "DEF"], [c3f[f"{c}18"] for c in "GHI"])
    hepg2_24h_2 = ([c3f[f"{c}18"] for c in "DEF"], [c3f["G18"], c3f["I18"]])

    _, _, p_1h = pooled_t(*hepg2_1h)
    _, _, p_4h_3 = pooled_t(*hepg2_4h_3)
    _, _, p_4h_2 = pooled_t(*hepg2_4h_2)
    t3, df3, p_24h_3 = pooled_t(*hepg2_24h_3)
    t2, df2, p_24h_2 = pooled_t(*hepg2_24h_2)

    hs_full = holm_sidak([p_1h, p_4h_3, p_24h_3])[2]
    hs_drop18 = holm_sidak([p_1h, p_4h_3, p_24h_2])[2]
    hs_drop12_18 = holm_sidak([p_1h, p_4h_2, p_24h_2])[2]
    sidak3_drop18 = 1.0 - (1.0 - p_24h_2) ** 3

    print(f"Fig. 3c 24h HepG2 full (n=3,3):          t={t3:.4f}, df={df3}, raw p={p_24h_3:.5f}, step-down Holm-Sidak p={hs_full:.4f}")
    print(f"Fig. 3c 24h HepG2 drop H18 (n=3,2):      t={t2:.4f}, df={df2}, raw p={p_24h_2:.5f}, step-down Holm-Sidak p={hs_drop18:.4f} (k=2), 3-test Sidak p={sidak3_drop18:.4f}")
    print(f"Fig. 3c 24h HepG2 drop H12+H18 (n=3,2):  4h raw p={p_4h_2:.5f}, 24h step-down Holm-Sidak p={hs_drop12_18:.4f} (k=3)")
    assert abs(hs_full - 0.0419) < 0.0005
    assert abs(hs_drop18 - 0.0948) < 0.0005
    assert abs(hs_drop12_18 - 0.1387) < 0.0005
    assert abs(sidak3_drop18 - 0.1387) < 0.0005
    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
