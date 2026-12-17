#!/usr/bin/env python3
import hashlib
import pathlib
import urllib.request
from scipy import stats
import openpyxl

S001_URL = "https://journals.plos.org/plosbiology/article/file?type=supplementary&id=10.1371/journal.pbio.1002472.s001"
S001_SHA256 = "3d0177d61a062f4bfdcf2f5f5b957a6c81d84b8dd3e3b5a9556b076f67f38569"

TOPROW_ADJ = {
    ("0", "9"), ("9", "0"), ("1", "2"), ("2", "1"), ("2", "3"), ("3", "2"),
    ("3", "4"), ("4", "3"), ("4", "5"), ("5", "4"), ("5", "6"), ("6", "5"),
    ("6", "7"), ("7", "6"), ("7", "8"), ("8", "7"), ("8", "9"), ("9", "8"),
}
NUMPAD_POS = {
    "7": (0, 0), "8": (0, 1), "9": (0, 2),
    "4": (1, 0), "5": (1, 1), "6": (1, 2),
    "1": (2, 0), "2": (2, 1), "3": (2, 2),
    "0": (3, 0),
}


def is_numpad_adj(a: str, b: str) -> bool:
    r1, c1 = NUMPAD_POS[a]
    r2, c2 = NUMPAD_POS[b]
    return max(abs(r1 - r2), abs(c1 - c2)) <= 1


def fetch_or_load() -> pathlib.Path:
    for cand in (
        pathlib.Path("pbio.1002472.s001.xlsx"),
        pathlib.Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/pbio_1002472/files/pbio.1002472.s001.xlsx"),
    ):
        if cand.exists():
            digest = hashlib.sha256(cand.read_bytes()).hexdigest()
            assert digest == S001_SHA256, f"SHA-256 mismatch: {digest}"
            return cand
    out = pathlib.Path("pbio.1002472.s001.xlsx")
    req = urllib.request.Request(S001_URL, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == S001_SHA256, f"SHA-256 mismatch: {digest}"
    out.write_bytes(raw)
    return out


def main() -> None:
    p = fetch_or_load()
    wb = openpyxl.load_workbook(p, data_only=True)

    ws3 = wb["Figure 3"]
    fig3d_rows = list(range(28, 33)) + list(range(34, 40)) + list(range(41, 45)) + list(range(46, 52))
    mc1 = [ws3.cell(r, 2).value for r in fig3d_rows]
    areas = [ws3.cell(r, 3).value for r in fig3d_rows]
    assert len(mc1) == 21 and all(a == 350 for a in areas)
    assert ws3["B42"].value == 0.112345 and ws3["B44"].value == 0.112345
    assert ws3["B43"].value == 0.134567 and ws3["B30"].value == 0.0987643
    assert ws3["B31"].value == 0.1238765 and ws3["B48"].value == 0.5567834
    print("Fig. 3D verified: 21 MC1 entries, AREA=350 on all 21, exact keyboard runs incl. 0.112345 (x2), 0.134567, 0.0987643, 0.1238765")

    ws6 = wb["Figure 6"]
    tail_digits = []
    alt_hits = 0
    alt_tot = 0
    left_set = set("12345")
    for r in list(range(5, 13)) + list(range(15, 23)):
        for c in range(2, 18):
            v = ws6.cell(r, c).value
            if isinstance(v, float):
                s = repr(v)
                if "." in s:
                    frac = s.split(".")[1]
                    if len(frac) > 2:
                        t = frac[2:]
                        tail_digits.extend(t)
                        for a, b in zip(t, t[1:]):
                            alt_tot += 1
                            if (a in left_set) != (b in left_set):
                                alt_hits += 1
    zeros_6 = sum(1 for d in tail_digits if d == "0")
    assert len(tail_digits) >= 1100 and zeros_6 / len(tail_digits) < 0.015 and alt_hits / alt_tot > 0.68
    print(f"Fig. 6A-B verified: {len(tail_digits)} tail digits, zeros={zeros_6}/{len(tail_digits)} ({100*zeros_6/len(tail_digits):.2f}%), L/R QWERTY alternation={alt_hits}/{alt_tot} ({100*alt_hits/alt_tot:.1f}%)")

    ws11 = wb["Figure S11"]
    assert str(ws11["D8"].value).endswith("146541651") and str(ws11["C10"].value).endswith("146541651")
    s11_adj = s11_tot = 0
    for r in list(range(3, 12)) + list(range(15, 24)):
        for c in range(2, 6):
            v = ws11.cell(r, c).value
            if isinstance(v, float) and "." in repr(v):
                t = repr(v).split(".")[1][2:]
                for a, b in zip(t, t[1:]):
                    s11_tot += 1
                    if is_numpad_adj(a, b):
                        s11_adj += 1
    assert s11_tot >= 450 and s11_adj / s11_tot > 0.70
    print(f"S10 Fig (Figure S11) verified: numpad adjacency={s11_adj}/{s11_tot} ({100*s11_adj/s11_tot:.1f}%), shared 9-digit suffix 146541651 in D8 & C10")

    ws4 = wb["Figure S4"]
    assert repr(ws4["H6"].value) == "1.15464654321"
    assert repr(ws4["D7"].value) == "0.2897987654"
    assert repr(ws4["I9"].value) == "0.813456543"
    print("S4 Fig B verified: H6=1.15464654321, D7=0.2897987654, I9=0.813456543")

    ws5 = wb["Figure 5"]
    assert abs((ws5["A8"].value - ws5["G3"].value) - 4.0) < 1e-9
    assert [ws5.cell(r, 1).value for r in range(17, 20)] == [ws5.cell(r, 7).value for r in range(21, 24)]
    assert [ws5.cell(r, 3).value for r in (15, 16, 18, 19)] == [ws5.cell(r, 5).value for r in (3, 4, 6, 7)]
    assert abs((ws5["H19"].value - ws5["H6"].value) - 5.0) < 1e-9
    print("Fig. 5B verified: cross-condition and within-column cloned blocks (empty/cATP, NMNAT2/dNT, dCT)")

    wss3 = wb["Figure S3"]
    lyso1 = [wss3.cell(5, c).value for c in range(2, 105)]
    nmnat2_0 = [wss3.cell(30, c).value for c in range(2, 105)]
    assert lyso1 == nmnat2_0
    assert repr(wss3.cell(30, 5).value) == "0.0817" and repr(wss3.cell(32, 5).value) == "0.09817"
    print("S3 Fig verified: Lysozyme 1uM == NMNAT2 0uM (103/103), manual leading-digit insertion 0.0817 -> 0.09817")

    wss2 = wb["Figure S2"]
    s2_adj = s2_tot = 0
    for row in wss2.iter_rows(values_only=True):
        for v in row:
            if isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 100:
                ds = "".join(ch for ch in str(int(round(v))) if ch.isdigit())
                for a, b in zip(ds, ds[1:]):
                    s2_tot += 1
                    if a != b and is_numpad_adj(a, b):
                        s2_adj += 1
    assert s2_tot >= 20 and s2_adj / s2_tot < 0.55
    print(f"Clean internal control S2 Fig (2012 luciferase) verified: numpad adjacency={s2_adj}/{s2_tot} ({100*s2_adj/s2_tot:.1f}%, normal vs 43% null)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
