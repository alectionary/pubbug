import math
import numpy as np
from scipy import stats

N_A = 129
N_B = 130

TABLE3_ROWS = [
    ("Complete response", 112, 100, 0.114),
    ("Persistence", 10, 21, 0.037),
    ("Progression", 7, 9, 0.617),
    ("Recurrence (total)", 20, 14, 0.123),
    ("Loco-regional", 4, 4, 0.871),
    ("Systemic", 13, 7, 0.029),
    ("Loco-regional + systemic", 3, 3, 0.910),
    ("Alive", 108, 101, 0.254),
]


def cmh_min_p(k1, k2, strata):
    best_p = 1.0
    (n1a, n2a), (n1b, n2b) = strata
    for a1 in range(max(0, k1 - n1b), min(k1, n1a) + 1):
        b1 = k1 - a1
        for a2 in range(max(0, k2 - n2b), min(k2, n2a) + 1):
            b2 = k2 - a2
            num = 0.0
            den = 0.0
            for x1, m1, x2, m2 in [(a1, n1a, a2, n2a), (b1, n1b, b2, n2b)]:
                nt = m1 + m2
                kt = x1 + x2
                num += x1 - (m1 * kt) / nt
                den += (m1 * m2 * kt * (nt - kt)) / (nt * nt * (nt - 1))
            if den > 0:
                p = float(stats.chi2.sf((num * num) / den, 1))
                if p < best_p:
                    best_p = p
    return best_p


def main():
    mismatches = 0
    for name, k1, k2, p_rep in TABLE3_ROWS:
        tab = np.array([[k1, N_A - k1], [k2, N_B - k2]], dtype=int)
        _, p_chi2, _, _ = stats.chi2_contingency(tab, correction=False)
        _, p_yates, _, _ = stats.chi2_contingency(tab, correction=True)
        _, p_fisher = stats.fisher_exact(tab, alternative="two-sided")
        ok = abs(p_chi2 - p_rep) <= 0.002
        if not ok:
            mismatches += 1
        print(f"{name:26s} {k1:3d}/129 vs {k2:3d}/130 | rep={p_rep:.3f} chi2={p_chi2:.4f} fisher={p_fisher:.4f} yates={p_yates:.4f} ok={ok}")
    assert mismatches == 6

    _, p_sys_chi2, _, _ = stats.chi2_contingency([[13, 116], [7, 123]], correction=False)
    _, p_sys_fisher = stats.fisher_exact([[13, 116], [7, 123]], alternative="two-sided")
    _, p_sys_1s = stats.fisher_exact([[13, 116], [7, 123]], alternative="greater")
    assert p_sys_chi2 > 0.15 and p_sys_fisher > 0.17 and p_sys_1s > 0.11

    p_cmh_stage = cmh_min_p(13, 7, [(80, 85), (49, 45)])
    p_cmh_hist = cmh_min_p(13, 7, [(98, 100), (31, 30)])
    print(f"Exhaustive CMH min p: Stage={p_cmh_stage:.4f}, Histology={p_cmh_hist:.4f}")
    assert p_cmh_stage > 0.11 and p_cmh_hist > 0.12

    _, p_cr_chi2, _, _ = stats.chi2_contingency([[112, 17], [100, 30]], correction=False)
    assert p_cr_chi2 < 0.04

    _, p_261_os, _, _ = stats.chi2_contingency([[18, 112], [25, 106]], correction=False)
    print(f"Contaminated N=261 OS 18/130 vs 25/131 chi2 = {p_261_os:.4f} (matches Table 3 rep 0.254!)")
    assert abs(p_261_os - 0.254) < 0.001

    assert 72 + 13 + 2 == 87 and 87 != 85
    assert 109 + 124 == 233 and 233 != 223
    assert 27.4 > max(20.2, 17.6)

    print("ALL ASSERTIONS PASSED (6/8 Table 3 p-values fail, sole benefit P=0.029 -> 0.1572, hidden CR harm P=0.114 -> 0.0388, N=261 leak)")


if __name__ == "__main__":
    main()
