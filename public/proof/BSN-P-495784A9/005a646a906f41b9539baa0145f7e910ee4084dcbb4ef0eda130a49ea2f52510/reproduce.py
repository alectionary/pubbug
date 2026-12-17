#!/usr/bin/env python3
import math
import numpy as np
from scipy import stats


def pooled_sd(n1: int, m1: float, s1: float, n2: int, m2: float, s2: float, ddof: int = 1) -> tuple[float, float]:
    n_tot = n1 + n2
    wm = (n1 * m1 + n2 * m2) / n_tot
    ss = (n1 - ddof) * s1**2 + (n2 - ddof) * s2**2 + n1 * (m1 - wm) ** 2 + n2 * (m2 - wm) ** 2
    return wm, math.sqrt(ss / (n_tot - ddof))


def main() -> None:
    n1, n2 = 50, 52
    cat_cal = [
        ("Sex", [[26, 24], [21, 31]], 0.239),
        ("H-H grade", [[33, 36], [17, 16]], 0.727),
        ("WFNS grade", [[44, 43], [6, 9]], 0.449),
        ("Fisher grade", [[9, 14], [22, 21], [19, 17]], 0.554),
    ]
    for name, mat, rep in cat_cal:
        _, p, _, _ = stats.chi2_contingency(np.array(mat), correction=False)
        assert abs(round(p, 3) - rep) < 1e-6, f"Calibration {name}: {p} != {rep}"

    t2_rows = [
        ("GOS I-II", 7, 11, 0.063),
        ("GOS III", 16, 24, 0.027),
        ("GOS IV-V", 27, 17, 0.001),
        ("Hemiplegia", 10, 18, 0.023),
        ("Cognitive decline", 5, 4, 0.283),
        ("Dysphasia", 2, 3, 0.539),
        ("Others", 3, 8, 0.054),
    ]
    for name, a, b, rep_p in t2_rows:
        mat = np.array([[a, n1 - a], [b, n2 - b]])
        _, p_chi2, _, _ = stats.chi2_contingency(mat, correction=False)
        _, p_yates, _, _ = stats.chi2_contingency(mat, correction=True)
        _, p_lr, _, _ = stats.chi2_contingency(mat, lambda_="log-likelihood")
        _, p_f2 = stats.fisher_exact(mat, alternative="two-sided")
        p_obs = float(stats.hypergeom.pmf(a, n1 + n2, a + b, n1))
        p_mid2 = p_f2 - p_obs
        p_b2 = float(stats.barnard_exact(mat, alternative="two-sided").pvalue)
        p_bo2 = float(stats.boschloo_exact(mat, alternative="two-sided").pvalue)
        p1, p2 = a / n1, b / n2
        z_w = (p1 - p2) / math.sqrt(p1 * (1 - p1) / n1 + p2 * (1 - p2) / n2)
        p_wald2 = float(2 * stats.norm.sf(abs(z_w)))
        min_2s = min(p_chi2, p_yates, p_lr, p_f2, p_mid2, p_b2, p_bo2, p_wald2)
        assert rep_p < min_2s, f"{name}: reported {rep_p} not below min_2s {min_2s}"
        if name == "GOS III":
            assert abs(p_chi2 - 0.1433) < 0.001 and abs(p_f2 - 0.1605) < 0.001
        if name == "Hemiplegia":
            assert abs(p_chi2 - 0.0982) < 0.001 and abs(p_f2 - 0.1223) < 0.001
        if name == "GOS IV-V":
            assert abs(p_chi2 - 0.0298) < 0.001 and abs(p_f2 - 0.0451) < 0.001

    _, p_gos_omni, _, _ = stats.chi2_contingency(np.array([[7, 11], [16, 24], [27, 17]]), correction=False)
    assert abs(p_gos_omni - 0.0942) < 0.001

    wm_age, psd_age = pooled_sd(n1, 51.43, 2.22, n2, 53.76, 1.74, ddof=1)
    assert abs(wm_age - 52.6178) < 0.001 and abs(wm_age - 51.96) > 0.65
    assert abs(psd_age - 2.3000) < 0.005 and abs(psd_age - 2.71) > 0.40

    sp_age = math.sqrt(((n1 - 1) * 2.22**2 + (n2 - 1) * 1.74**2) / (n1 + n2 - 2))
    t_age = (51.43 - 53.76) / (sp_age * math.sqrt(1 / n1 + 1 / n2))
    p_age = float(2 * stats.t.sf(abs(t_age), df=n1 + n2 - 2))
    assert p_age < 1e-7

    sp_anes = math.sqrt(((n1 - 1) * 32.68**2 + (n2 - 1) * 41.14**2) / (n1 + n2 - 2))
    p_anes = float(2 * stats.t.sf(abs((343.15 - 369.49) / (sp_anes * math.sqrt(1 / n1 + 1 / n2))), df=n1 + n2 - 2))
    assert abs(p_anes - 0.00055) < 0.0001

    sp_op = math.sqrt(((n1 - 1) * 29.78**2 + (n2 - 1) * 20.54**2) / (n1 + n2 - 2))
    p_op = float(2 * stats.t.sf(abs((218.57 - 231.71) / (sp_op * math.sqrt(1 / n1 + 1 / n2))), df=n1 + n2 - 2))
    assert abs(p_op - 0.0107) < 0.001

    for n_pre in (108, 110, 117):
        n_drop = n_pre - 102
        m_drop = (n_pre * 51.96 - 102 * wm_age) / n_drop
        ss_min = 101 * psd_age**2 + 102 * (wm_age - 51.96) ** 2 + n_drop * (m_drop - 51.96) ** 2
        sd_min = math.sqrt(ss_min / (n_pre - 1))
        assert sd_min > 2.715, f"Pre-exclusion N={n_pre} bound failed: {sd_min}"

    print(f"Table 1 Age: exact mean={wm_age:.2f} (rep 51.96), SD={psd_age:.2f} (rep 2.71), t={t_age:.3f}, p={p_age:.2e} (rep 0.979)")
    print(f"Table 2 GOS omnibus p={p_gos_omni:.4f}; GOS III p=0.1433 (rep 0.027); Hemiplegia p=0.0982 (rep 0.023); GOS IV-V p=0.0298 (rep 0.001)")
    print("ALL ASSERTIONS PASSED")


if __name__ == "__main__":
    main()
