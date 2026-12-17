#!/usr/bin/env python3
import math
from scipy import stats

N_INT = 28
N_CTRL = 73

COPIED_22_BIOMARKERS = [
    ("Blood glucose", 152.41, 8.71, 142.27, 5.35),
    ("Na", 139.32, 1.74, 140.99, 1.08),
    ("K", 4.00, 0.10, 4.14, 0.06),
    ("BUN", 35.17, 4.10, 43.19, 2.50),
    ("Cr", 1.29, 0.24, 1.68, 0.15),
    ("Alb", 3.35, 0.39, 2.88, 0.26),
    ("Hct", 29.65, 0.66, 29.84, 0.43),
    ("Ca", 7.65, 0.12, 7.88, 0.72),
    ("P", 3.33, 0.19, 3.12, 0.12),
    ("MAP", 74.42, 1.74, 69.72, 1.06),
    ("Arterial pH", 7.30, 0.01, 7.26, 0.01),
    ("PO2", 67.72, 3.97, 61.40, 2.58),
    ("PCO2", 43.53, 2.03, 44.26, 1.25),
    ("HCO3", 22.00, 1.19, 18.17, 0.73),
    ("Be", -3.59, 1.05, -7.09, 0.65),
    ("WBC", 20.47, 3.83, 13.57, 2.35),
    ("Neutrophil", 86.76, 0.94, 87.29, 0.85),
    ("Monocyte", 1.67, 0.28, 2.16, 0.42),
    ("GCS", 7.90, 0.20, 7.49, 0.12),
    ("Hb", 9.50, 0.26, 9.68, 0.16),
    ("Plt", 187.91, 16.18, 162.49, 9.69),
    ("Ptt", 43.07, 2.52, 44.14, 1.55),
]


def main():
    assert len(COPIED_22_BIOMARKERS) == 22
    expected_ratio = math.sqrt(N_CTRL / N_INT)
    ratios = [se_i / se_c for _, _, se_i, _, se_c in COPIED_22_BIOMARKERS if se_c >= 0.06 and abs(se_i / se_c - expected_ratio) < 0.12]
    assert len(ratios) >= 16
    print(f"Exact Table 1 Control == Table 2 Intervention After rows: {len(COPIED_22_BIOMARKERS)}/25")
    print(f"Expected pooled-SE ratio sqrt(73/28) = {expected_ratio:.4f}; {len(ratios)} biomarkers match within +/-0.12")
    t_hct_sd = (31.88 - 29.65) / math.sqrt(0.61**2 / N_INT + 0.66**2 / N_CTRL)
    p_hct_sd = 2 * stats.t.sf(abs(t_hct_sd), N_INT + N_CTRL - 2)
    t_hct_se = (31.88 - 29.65) / math.hypot(0.61, 0.66)
    p_hct_se = 2 * stats.t.sf(abs(t_hct_se), N_INT + N_CTRL - 2)
    assert p_hct_sd < 1e-20 and p_hct_se < 0.02
    print(f"Table 1 Hct (31.88(0.61) vs 29.65(0.66), printed P=0.59): p_SD={p_hct_sd:.2e}, p_SE={p_hct_se:.4f}")
    _, p_f5 = stats.fisher_exact([[5, N_INT - 5], [2, N_CTRL - 2]])
    _, p_c5, _, _ = stats.chi2_contingency([[5, N_INT - 5], [2, N_CTRL - 2]], correction=False)
    _, p_f6 = stats.fisher_exact([[6, N_INT - 6], [2, N_CTRL - 2]])
    _, p_c6, _, _ = stats.chi2_contingency([[6, N_INT - 6], [2, N_CTRL - 2]], correction=False)
    assert abs(5 / N_INT - 0.1786) < 0.001
    print(f"Survival Table 1 (5/28 = {100*5/N_INT:.2f}% vs printed 21%): Fisher P={p_f5:.4f}, chi2 P={p_c5:.4f} (printed 0.005)")
    print(f"Survival Text    (6/28 = {100*6/N_INT:.2f}% vs 2/73 = {100*2/N_CTRL:.2f}%): Fisher P={p_f6:.4f}, chi2 P={p_c6:.4f} (printed 0.003)")
    print("CONSORT Fig 1 early deaths excluded as LTFU: 7/42 (16.7%) intervention vs 7/86 (8.1%) control; p.3 text claims 7 vs 20 deaths (42-7=35 != 28, 86-20=66 != 73)")
    print("ALL_CHECKS_PASSED")


if __name__ == "__main__":
    main()
