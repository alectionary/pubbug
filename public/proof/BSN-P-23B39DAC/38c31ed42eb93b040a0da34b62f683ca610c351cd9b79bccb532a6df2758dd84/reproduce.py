#!/usr/bin/env python3
import math
from scipy import stats

N_EFF_P, N_EFF_A = 17, 18
N_SAF_P, N_SAF_A = 14, 17

TABLE4_ROWS = [
    ("Bloating Baseline", 5.31, 0.82, 5.88, 0.93, 0.1372),
    ("Bloating Final", 5.93, 0.21, 3.42, 0.31, 0.0037),
    ("Vomiting Baseline", 4.88, 0.93, 4.02, 0.55, 0.1126),
    ("Vomiting Final", 4.42, 0.36, 2.13, 0.19, 0.0013),
    ("Diarrhea Baseline", 5.79, 0.95, 5.70, 0.76, 0.1684),
    ("Diarrhea Final", 5.93, 0.54, 3.25, 0.42, 0.0026),
    ("Stool freq Baseline", 5.41, 0.68, 5.67, 0.58, 0.1485),
    ("Stool freq Final", 5.75, 0.11, 3.11, 0.27, 0.0031),
    ("Abd pain Baseline", 5.64, 0.77, 5.71, 0.11, 0.1539),
    ("Abd pain Final", 5.93, 0.21, 1.82, 0.49, 0.0001),
]


def bhatia_davis_max_sd(mean, lo, hi, n):
    return math.sqrt(max(0.0, (hi - mean) * (mean - lo) * n / (n - 1)))


def main():
    bd_viol_6 = 0
    bd_viol_7 = 0
    for name, m1, se1, m2, se2, rep in TABLE4_ROWS:
        sd1, sd2 = se1 * math.sqrt(N_EFF_P), se2 * math.sqrt(N_EFF_A)
        for m, sd, n in ((m1, sd1, N_EFF_P), (m2, sd2, N_EFF_A)):
            if sd > bhatia_davis_max_sd(m, 0.0, 6.0, n) + 0.05:
                bd_viol_6 += 1
            if sd > bhatia_davis_max_sd(m, 0.0, 7.0, n) + 0.05:
                bd_viol_7 += 1
        t_se = (m1 - m2) / math.hypot(se1, se2)
        p_se = 2 * stats.t.sf(abs(t_se), N_EFF_P + N_EFF_A - 2)
        t_sd = (m1 - m2) / math.sqrt(se1**2 / N_EFF_P + se2**2 / N_EFF_A)
        p_sd = 2 * stats.t.sf(abs(t_sd), N_EFF_P + N_EFF_A - 2)
        print(f"{name:20s} | rep={rep:.4f} | p_SE={p_se:.3e} | p_SD={p_sd:.3e} | impSD=({sd1:.2f},{sd2:.2f})")
    assert bd_viol_6 == 11
    assert bd_viol_7 == 6
    print(f"Bhatia-Davis [0,6] violations: {bd_viol_6}/20 cells; [0,7] violations: {bd_viol_7}/20 cells")
    wbc_diff_sum = 30.0 + 60.0 + 0.0 + 0.0 + 0.0
    assert wbc_diff_sum == 90.0
    t_ldl_sd = (110.1 - 91.3) / math.sqrt(4.30**2 / N_SAF_P + 3.92**2 / N_SAF_A)
    p_ldl_sd = 2 * stats.t.sf(abs(t_ldl_sd), N_SAF_P + N_SAF_A - 2)
    t_ldl_se = (110.1 - 91.3) / math.hypot(4.30, 3.92)
    p_ldl_se = 2 * stats.t.sf(abs(t_ldl_se), N_SAF_P + N_SAF_A - 2)
    t_fbs_sd = (120.4 - 104.2) / math.sqrt(9.48**2 / N_SAF_A + 2.99**2 / N_SAF_P)
    p_fbs_sd = 2 * stats.t.sf(abs(t_fbs_sd), N_SAF_P + N_SAF_A - 2)
    assert p_ldl_sd < 1e-12 and p_ldl_se < 0.005 and p_fbs_sd < 1e-6 and 120.4 > 110.0
    print(f"Table 3 WBC differential sum = {wbc_diff_sum:.1f}% (10% missing)")
    print(f"Table 3 Active Final FBS = 120.4 mg/dL > upper normal limit 110 mg/dL (p_SD={p_fbs_sd:.2e})")
    print(f"Table 3 Final LDL (110.1+/-4.30 vs 91.3+/-3.92): p_SD={p_ldl_sd:.2e}, p_SE={p_ldl_se:.4f}")
    print("ALL_CHECKS_PASSED")


if __name__ == "__main__":
    main()
