#!/usr/bin/env python3
import hashlib
import math
import pathlib
import urllib.request
import numpy as np
import openpyxl
from scipy import stats

S007_URL = "https://journals.plos.org/plosgenetics/article/file?type=supplementary&id=10.1371/journal.pgen.1011964.s007"
S007_SHA256 = "d16499afd0cf9368bab5fe5df6d68af58cd94bf816c833e949e122ee9ef36f4a"


def fetch_or_load(url: str, filename: str, expected_sha: str) -> pathlib.Path:
    for candidate in (
        pathlib.Path(filename),
        pathlib.Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/pgen_1011964") / filename,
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


def main() -> None:
    p = fetch_or_load(S007_URL, "s007.xlsx", S007_SHA256)
    wb = openpyxl.load_workbook(p, data_only=True)

    ws6b = wb["Fig 6B"]
    max_err_ctrl = 0.0
    for r in range(2, 8):
        for c in range(2, 5):
            v1 = float(ws6b.cell(r, c).value)
            v2 = float(ws6b.cell(r, c + 3).value)
            max_err_ctrl = max(max_err_ctrl, abs(v2 - 0.98 * v1))
    assert max_err_ctrl < 1e-12
    bag6_ctrl = [float(ws6b.cell(3, c).value) for c in range(2, 8)]
    ubl4a_ctrl = [float(ws6b.cell(4, c).value) for c in range(2, 8)]
    assert bag6_ctrl == ubl4a_ctrl
    bag6_ko = [float(ws6b.cell(3, c).value) for c in range(8, 12)]
    ubl4a_ko = [float(ws6b.cell(4, c).value) for c in range(8, 12)]
    diffs_ubl = [round(u - b, 12) for u, b in zip(ubl4a_ko, bag6_ko)]
    assert diffs_ubl == [-0.1, -0.1, -0.2, -0.2]
    assert abs(float(ws6b.cell(6, 12).value) - float(ws6b.cell(7, 12).value)) < 1e-12
    print(f"Fig 6B: 18/18 Ctrl E-G == 0.98 * B-D (max_err={max_err_ctrl:.2e}); UBL4A Ctrl == BAG6 verbatim; UBL4A KO - BAG6 KO == {diffs_ubl}")

    ws6d = wb["Fig 6D"]
    psd_be = []
    psd_fh = []
    for r in range(2, 6):
        be = [float(ws6d.cell(r, c).value) for c in range(2, 6)]
        fh = [float(ws6d.cell(r, c).value) for c in range(6, 9)]
        x4 = 4.0 - sum(fh)
        psd_be.append(float(np.std(be, ddof=0)))
        psd_fh.append(float(np.std(fh + [x4], ddof=0)))
    assert all(abs(x - 0.06) < 2e-5 for x in psd_be)
    assert all(abs(x - 0.05) < 4e-5 for x in psd_fh)
    jph2_mo = [float(ws6d.cell(3, c).value) for c in range(13, 16)]
    emd_mo = [float(ws6d.cell(4, c).value) for c in range(13, 16)]
    assert all(abs((j - e) - 0.30) < 1e-12 for j, e in zip(jph2_mo, emd_mo))
    assert abs((float(ws6d.cell(5, 16).value) - float(ws6d.cell(4, 16).value)) - 0.50) < 1e-12
    print(f"Fig 6D: 4/4 Ctrl B-E pstdev={[round(x, 6) for x in psd_be]}; 4/4 Ctrl F-H+x4 pstdev={[round(x, 6) for x in psd_fh]}; EMD M-O == JPH2 - 0.3000")

    ws6f = wb["Fig 6F"]
    sums6f = [round(sum(float(ws6f.cell(r, c).value) for c in range(9, 17)), 4) for r in range(2, 8)]
    assert sums6f == [7.9999, 8.2, 8.3, 8.0, 8.0001, 6.3999]
    p_6f = (3.0 / 1000.0) ** 6
    print(f"Fig 6F: 6/6 Asna1-icKO sums={sums6f} (all within +/-0.0001 of 0.1000 multiples, joint P={p_6f:.2e})")

    ws1h = wb["Fig 1H"]
    assert float(ws1h.cell(2, 9).value) == float(ws1h.cell(3, 9).value)
    assert float(ws1h.cell(2, 10).value) == float(ws1h.cell(3, 10).value)

    ws5h = wb["Fig 5H"]
    myh6_ctrl = [float(ws5h.cell(4, c).value) for c in range(2, 5)]
    myh6_ko = [float(ws5h.cell(4, c).value) for c in range(5, 8)]
    p_myh6 = float(stats.ttest_ind(myh6_ctrl, myh6_ko, equal_var=True).pvalue)
    assert np.mean(myh6_ko) < np.mean(myh6_ctrl) and p_myh6 > 0.40
    print(f"Fig 5H MYH6: Ctrl={np.mean(myh6_ctrl):.2f} vs Asna1-icKO={np.mean(myh6_ko):.2f} (p={p_myh6:.3f}, opposite direction to published *** upregulation)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
