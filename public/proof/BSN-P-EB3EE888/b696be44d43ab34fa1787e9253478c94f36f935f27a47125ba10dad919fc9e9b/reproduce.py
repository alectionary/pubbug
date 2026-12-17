#!/usr/bin/env python3
import hashlib
import io
import math
import urllib.request
from pathlib import Path

import openpyxl
from scipy import stats

FILES = {
    "elife-54693-fig3-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/54693/elife-54693-fig3-data1-v1.xlsx",
        "19962ceb21843d4c152248f6b915bdfcda7026288ebd1ac98047a50be5686657",
    ),
    "elife-54693-fig3-figsupp1-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/54693/elife-54693-fig3-figsupp1-data1-v1.xlsx",
        "326d7e5136a1a03c38dd85f80c0fca2d222fb9b2883ea5569e69fe24fbcfae2d",
    ),
    "elife-54693-fig5-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/54693/elife-54693-fig5-data1-v1.xlsx",
        "320d105e09dda059f138dc036eb433729a2b4df9fe43a4f2b922e107e1b6ad36",
    ),
    "elife-54693-fig5-figsupp1-data1-v1.xlsx": (
        "https://cdn.elifesciences.org/articles/54693/elife-54693-fig5-figsupp1-data1-v1.xlsx",
        "31da4fe3ba96dbc8a35815fd58da0bf57d40794da77b17597bbf899ba58a472d",
    ),
}


def load_workbook_bytes(name: str) -> bytes:
    url, expected = FILES[name]
    local = Path(name)
    if local.exists():
        raw = local.read_bytes()
    else:
        req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected, f"SHA-256 mismatch for {name}: {digest} != {expected}"
    return raw


def adj_counts(values: list[float]) -> tuple[int, int]:
    adj = 0
    tot = 0
    for v in values:
        digits = [int(ch) for ch in repr(v) if ch.isdigit()]
        for a, b in zip(digits, digits[1:]):
            tot += 1
            if abs(a - b) == 1:
                adj += 1
    return adj, tot


def is_short_decimal(v: float, tol: float = 1e-13) -> bool:
    for d in range(1, 10):
        if abs(v - round(v, d)) < tol:
            if d >= 4 and abs(v - round(v, d - 1)) >= tol:
                return True
            if d < 4:
                return False
    return False


def main() -> None:
    wb3 = openpyxl.load_workbook(io.BytesIO(load_workbook_bytes("elife-54693-fig3-data1-v1.xlsx")), data_only=True)
    wb3s = openpyxl.load_workbook(io.BytesIO(load_workbook_bytes("elife-54693-fig3-figsupp1-data1-v1.xlsx")), data_only=True)
    wb5 = openpyxl.load_workbook(io.BytesIO(load_workbook_bytes("elife-54693-fig5-data1-v1.xlsx")), data_only=True)
    wb5s = openpyxl.load_workbook(io.BytesIO(load_workbook_bytes("elife-54693-fig5-figsupp1-data1-v1.xlsx")), data_only=True)

    ws3b = wb3["Figure 3B"]
    sample_rows = [3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19]
    il6 = [ws3b.cell(r, 6).value for r in sample_rows]
    il8 = [ws3b.cell(r, 7).value for r in sample_rows]
    others = [
        ws3b.cell(r, c).value
        for c in range(2, 21)
        if c not in (6, 7)
        for r in sample_rows
        if isinstance(ws3b.cell(r, c).value, (int, float))
    ]
    a6, t6 = adj_counts(il6)
    a8, t8 = adj_counts(il8)
    ao, to = adj_counts(others)
    p6 = stats.binomtest(a6, t6, 0.18, alternative="greater").pvalue
    p8 = stats.binomtest(a8, t8, 0.18, alternative="greater").pvalue
    po = stats.binomtest(ao, to, 0.18, alternative="greater").pvalue
    print(f"Figure 3B IL-6 adj={a6}/{t6} ({a6/t6:.4f}, p={p6:.3e})")
    print(f"Figure 3B IL-8 adj={a8}/{t8} ({a8/t8:.4f}, p={p8:.3e})")
    print(f"Figure 3B 17 control cytokines adj={ao}/{to} ({ao/to:.4f}, p={po:.3f})")
    assert ws3b["F17"].value == 654.321789654321
    assert ws3b["F11"].value == 421.765439876543
    assert ws3b["G4"].value == 98764.6654328765
    assert ws3b["G10"].value == 1234.5464324654
    assert ws3b["G11"].value == 2345.8765942
    assert p6 < 1e-10 and p8 < 1e-5 and po > 0.4

    ws3c = wb3["Figure 3C"]
    implied_f3 = ws3b["F9"].value / ws3c["C10"].value
    implied_f4 = ws3b["F10"].value / ws3c["C11"].value
    implied_g5 = ws3b["G11"].value / ws3c["D12"].value
    print(f"Figure 3C back-solved ceilings: F3={implied_f3:.10f}, F4={implied_f4:.10f}, G5={implied_g5:.10f}")
    assert abs(implied_f3 - 10725.0) < 1e-9
    assert abs(implied_f4 - 10725.0) < 1e-9
    assert abs(implied_g5 - 11300.0) < 1e-9

    ctrl6 = [ws3b.cell(r, 6).value for r in (3, 4, 5, 6, 7)]
    ovan6 = [ws3b.cell(r, 6).value for r in (9, 10, 11, 12, 13)]
    rg6 = [ws3b.cell(r, 6).value for r in (15, 16, 17, 18, 19)]
    p_ovan_all = stats.ttest_rel(ctrl6, ovan6).pvalue
    p_ovan_clean = stats.ttest_rel([ctrl6[0], ctrl6[1]], [ovan6[0], ovan6[1]]).pvalue
    p_rg_clean = stats.ttest_rel([ctrl6[i] for i in (0, 1, 3, 4)], [rg6[i] for i in (0, 1, 3, 4)]).pvalue
    print(f"IL-6 paired t: o-Van all={p_ovan_all:.4f} -> clean={p_ovan_clean:.4f}; RG clean={p_rg_clean:.4f}")
    assert p_ovan_all < 0.05 and p_ovan_clean > 0.05 and p_rg_clean > 0.05

    s3_short = []
    s3_full = []
    for sh in ("Figure S3-B", "Figure S3-C"):
        ws = wb3s[sh]
        for r in range(3, 83):
            for c in range(2, 7):
                v = ws.cell(r, c).value
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    if (sh, r, c) in (("Figure S3-B", 78, 4), ("Figure S3-C", 78, 4)):
                        s3_full.append(float(v))
                    elif is_short_decimal(float(v)):
                        s3_short.append(float(v))
                    else:
                        s3_full.append(float(v))
    as3, ts3 = adj_counts(s3_short)
    af3, tf3 = adj_counts(s3_full)
    ps3 = stats.binomtest(as3, ts3, 0.18, alternative="greater").pvalue
    pf3 = stats.binomtest(af3, tf3, 0.18, alternative="greater").pvalue
    print(f"Figure S3-B/C: {len(s3_short)} short cells adj={as3}/{ts3} ({as3/ts3:.4f}, p={ps3:.3e}) vs {len(s3_full)} full adj={af3}/{tf3} ({af3/tf3:.4f}, p={pf3:.3f})")
    assert len(s3_short) == 83 and ps3 < 1e-30 and pf3 > 0.4

    ws_s3c = wb3s["Figure S3-C"]
    ws_3ae = wb3["Figure 3A-e"]
    assert ws_s3c["B36"].value == ws_s3c["B34"].value == ws_3ae["G23"].value
    assert ws_s3c["D36"].value == ws_s3c["D34"].value == ws_3ae["I23"].value
    assert ws_s3c["C36"].value is None and ws_s3c["E36"].value is None and ws_s3c["F36"].value is None

    fig5_cytokines = set()
    for sh in ("Figure 5A", "Figure 5B"):
        ws = wb5[sh]
        for r in range(1, ws.max_row + 1):
            v = ws.cell(r, 1).value
            if isinstance(v, str) and v.strip():
                fig5_cytokines.add(v.strip())
    s4_short = []
    s4_full = []
    s4_in_fig5 = 0
    for sh in ("Figure S4A", "Figure S4B", "Figure S4C"):
        ws = wb5s[sh]
        for r in range(3, 83):
            cname = str(ws.cell(r, 1).value or "").strip()
            for c in range(2, 6):
                v = ws.cell(r, c).value
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    if is_short_decimal(float(v)):
                        s4_short.append(round(100.0 + float(v), 9))
                        if cname in fig5_cytokines or cname.split()[0] in ("GRO", "LIGHT", "OPN"):
                            s4_in_fig5 += 1
                    else:
                        s4_full.append(float(v))
    as4, ts4 = adj_counts(s4_short)
    af4, tf4 = adj_counts(s4_full)
    ps4 = stats.binomtest(as4, ts4, 0.18, alternative="greater").pvalue
    pf4 = stats.binomtest(af4, tf4, 0.18, alternative="greater").pvalue
    print(f"Figure S4A-C: {len(s4_short)} short cells ({s4_in_fig5}/{len(s4_short)} in Fig 5A/5B), pre-sub adj={as4}/{ts4} ({as4/ts4:.4f}, p={ps4:.3e}) vs {len(s4_full)} full adj={af4}/{tf4} ({af4/tf4:.4f}, p={pf4:.3f})")
    assert len(s4_short) == 19 and s4_in_fig5 == 19 and ps4 < 1e-8 and pf4 > 0.5
    print("ALL CHERIF 2020 CHECKS PASSED")


if __name__ == "__main__":
    main()
