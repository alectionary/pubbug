#!/usr/bin/env python3
import hashlib
import math
import pathlib
import struct
import urllib.request
import numpy as np
import openpyxl
from scipy import stats

S027_URL = "https://journals.plos.org/plosbiology/article/file?type=supplementary&id=10.1371/journal.pbio.3004016.s027"
S028_URL = "https://journals.plos.org/plosbiology/article/file?type=supplementary&id=10.1371/journal.pbio.3004016.s028"
S027_SHA256 = "72d70cb7749d9424988dcb5fe98c7a6573d8e64c0a630bdae41aa0c0f0d573c0"
S028_SHA256 = "929f01bf9c5d078f43c443c67f22d86ed8d765a028a00fc46e99c9d18ae31257"

SEQ5 = (
    "01234", "12345", "23456", "34567", "45678", "56789", "67890",
    "98765", "87654", "76543", "65432", "54321", "43210",
)


def fetch_or_load(url: str, filename: str, expected_sha: str) -> pathlib.Path:
    for candidate in (
        pathlib.Path(filename),
        pathlib.Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/pbio_3004016") / filename,
    ):
        if candidate.exists():
            digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
            assert digest == expected_sha, f"SHA-256 mismatch for {candidate}: {digest}"
            return candidate
    out = pathlib.Path(filename)
    req = urllib.request.Request(url, headers={"User-Agent": "bunsen-reproduce/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
    digest = hashlib.sha256(raw).hexdigest()
    assert digest == expected_sha, f"SHA-256 mismatch for {url}: {digest}"
    out.write_bytes(raw)
    return out


def is_binary32_exact(val: float) -> bool:
    packed = struct.unpack("<f", struct.pack("<f", val))[0]
    return abs(val - float(packed)) < 1e-11


def main() -> None:
    p27 = fetch_or_load(S027_URL, "s027.xlsx", S027_SHA256)
    p28 = fetch_or_load(S028_URL, "s028.xlsx", S028_SHA256)
    wb27 = openpyxl.load_workbook(p27, data_only=True)
    wb28 = openpyxl.load_workbook(p28, data_only=True)

    ws2e = wb27["Fig 2E"]
    op50 = [float(ws2e.cell(r, 2).value) for r in range(3, 63)]
    pa14 = [float(ws2e.cell(r, 3).value) for r in range(3, 63)]
    base12 = [f"{v:.5f}"[:6] for v in op50[:12]]
    cycle_matches = sum(1 for v in op50[12:58] if f"{v:.5f}"[:6] in set(base12))
    assert len(op50) == 60 and len(pa14) == 60
    assert cycle_matches == 46
    assert abs(op50[11] - op50[57]) == 0.0
    p_prefix = (12.0 / 10000.0) ** 46
    print(f"Fig 2E OP50: 58/60 cyclic template ({cycle_matches}/46 follow-on prefix matches, P <= {p_prefix:.2e}), B14 == B60 == {op50[11]}")

    ws7c = wb27["Fig 7C"]
    raw7 = [[float(ws7c.cell(r, c).value) for r in range(3, 153)] for c in (2, 3, 4, 5)]
    e_backfill = [str(ws7c.cell(r, 5).value) for r in range(102, 153)]
    seq_hits = sum(1 for s in e_backfill if any(run in s.replace(".", "") for run in SEQ5))
    assert seq_hits == 46
    wt_mean_all = float(np.mean(raw7[0]))
    norm_all = [[v / wt_mean_all for v in col] for col in raw7]
    tukey_all = stats.tukey_hsd(*norm_all)
    p_elt3_all = float(tukey_all.pvalue[0, 2])
    p_dbl_all = float(tukey_all.pvalue[0, 3])
    assert abs(p_elt3_all - 0.002548) < 1e-4
    assert abs(p_dbl_all - 0.2215) < 5e-4
    wt_mean_99 = float(np.mean(raw7[0][:99]))
    norm_99 = [[v / wt_mean_99 for v in col[:99]] for col in raw7]
    tukey_99 = stats.tukey_hsd(*norm_99)
    p_dbl_99 = float(tukey_99.pvalue[0, 3])
    p_mwu_99 = float(stats.mannwhitneyu(norm_99[0], norm_99[3], alternative="two-sided").pvalue)
    assert p_dbl_99 < 0.02 and p_mwu_99 < 0.01
    print(f"Fig 7C: {seq_hits}/51 keyboard runs in E102:E152; nsif-1;elt-3 vs WT flips from p={p_dbl_all:.4f} (n=150) to p={p_dbl_99:.4f} Tukey / p={p_mwu_99:.4f} MWU (n=99)")

    ws15 = wb28["S15C Fig"]
    t12_cols = [2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18]
    t3_cols = [4, 7, 10, 13, 16, 19]
    t12_b32 = sum(1 for r in range(3, 34) for c in t12_cols if is_binary32_exact(float(ws15.cell(r, c).value)))
    t3_b32 = sum(1 for r in range(3, 34) for c in t3_cols if is_binary32_exact(float(ws15.cell(r, c).value)))
    act_t3_b32 = sum(1 for c in t3_cols if is_binary32_exact(float(ws15.cell(34, c).value)))
    _, p_fisher = stats.fisher_exact([[t12_b32, 372 - t12_b32], [t3_b32, 186 - t3_b32]])
    assert t12_b32 == 284 and t3_b32 == 0 and act_t3_b32 == 5
    e7 = float(ws15.cell(7, 5).value)
    h7 = float(ws15.cell(7, 8).value)
    i7 = float(ws15.cell(7, 9).value)
    assert abs((e7 - h7) - 0.60) < 1e-12 and abs((e7 - i7) - 0.72) < 1e-12
    print(f"S15C Fig: Tech 1&2 binary32={t12_b32}/372 vs Tech 3={t3_b32}/186 (Fisher p={p_fisher:.2e}), actin-1 Tech 3={act_t3_b32}/6")

    ws3c = wb27[" Fig 3C"]
    wt3_hi = [float(ws3c.cell(r, 2).value) for r in range(52, 153)]
    ns3_hi = [float(ws3c.cell(r, 3).value) for r in range(53, 153)]
    k_wt = float(stats.kurtosis(wt3_hi, fisher=True))
    k_ns = float(stats.kurtosis(ns3_hi, fisher=True))
    assert -1.35 < k_wt < -1.10 and -1.35 < k_ns < -1.05
    print(f"Fig 3C: Uniform padding excess kurtosis WT={k_wt:.3f}, nsif-1={k_ns:.3f} (theoretical Uniform=-1.200)")

    ws22 = wb28["S22E Fig"]
    s22_wt = [float(ws22.cell(r, 2).value) for r in range(3, 63)]
    s22_ns = [float(ws22.cell(r, 3).value) for r in range(3, 63)]
    s22_el = [float(ws22.cell(r, 4).value) for r in range(3, 63)]
    s22_db = [float(ws22.cell(r, 5).value) for r in range(3, 63)]
    p_s22 = float(stats.tukey_hsd(s22_wt, s22_ns, s22_el, s22_db).pvalue[0, 1])
    assert p_s22 > 0.90
    print(f"S22E Fig: Supplied WT ({np.mean(s22_wt):.3f}) vs nsif-1 ({np.mean(s22_ns):.3f}) Tukey p={p_s22:.3f} vs sheet claim <0.0001")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
