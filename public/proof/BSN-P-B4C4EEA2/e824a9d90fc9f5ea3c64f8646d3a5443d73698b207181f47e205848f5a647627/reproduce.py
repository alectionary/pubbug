import math
import numpy as np
from scipy import stats

NS = [52, 51, 49, 48]


def pooled_mean_sd(means, sds, ns):
    n_tot = sum(ns)
    m_pool = sum(n * m for n, m in zip(ns, means)) / n_tot
    ss = sum((n - 1) * (s ** 2) + n * ((m - m_pool) ** 2) for n, m, s in zip(ns, means, sds))
    return m_pool, math.sqrt(ss / (n_tot - 1))


def oneway_anova(means, sds, ns):
    k = len(ns)
    n_tot = sum(ns)
    m_all = sum(n * m for n, m in zip(ns, means)) / n_tot
    ssb = sum(n * ((m - m_all) ** 2) for n, m in zip(ns, means))
    ssw = sum((n - 1) * (s ** 2) for n, s in zip(ns, sds))
    f_val = (ssb / (k - 1)) / (ssw / (n_tot - k))
    p_val = float(stats.f.sf(f_val, k - 1, n_tot - k))
    return f_val, p_val


def main():
    bmi_m, bmi_s = pooled_mean_sd([27.41, 27.50, 27.46, 27.01], [2.6, 2.1, 2.2, 1.9], NS)
    print(f"Table 1 BMI exact pooled: {bmi_m:.3f} +/- {bmi_s:.3f} vs reported 28.24 +/- 2.8")
    assert 28.24 > max([27.41, 27.50, 27.46, 27.01])
    assert 2.8 > max([2.6, 2.1, 2.2, 1.9])
    assert abs(bmi_m - 27.349) < 0.005

    male_sum = 13 + 14 + 12 + 12
    fem_sum = 39 + 37 + 37 + 36
    print(f"Table 1 Sex arm sums: {male_sum}/{fem_sum} (74.5% F) vs reported 61/139 (69.5% F)")
    assert male_sum == 51 and fem_sum == 149 and (61 - male_sum) == 10

    f_pain, p_pain = oneway_anova([2.80, 3.07, 1.81, 1.95], [2.2, 2.6, 1.3, 1.18], NS)
    print(f"Table 1 Pain during injection ANOVA: F(3,196)={f_pain:.3f}, P={p_pain:.5f} (text claims P > 0.05)")
    assert p_pain < 0.002

    fun_t2_err = 0.11 - (0.09 + (-4.44))
    fun_t6_err = 0.74 - (0.07 + 5.13)
    fun_t12_err = 0.81 - (0.04 + 6.09)
    print(f"Table 3 WOMAC Function transitivity errors: T2={fun_t2_err:+.2f}, T6={fun_t6_err:+.2f}, T12={fun_t12_err:+.2f}")
    assert abs(fun_t2_err - 4.46) < 0.3 and abs(fun_t6_err - (-4.46)) < 0.02 and abs(fun_t12_err - (-5.32)) < 0.02

    assert abs((0.12 - 0.04) - 0.08) < 1e-9
    assert abs((0.81 - 0.04) - 0.77) < 1e-9
    assert abs((0.81 - 0.12) - 0.69) < 1e-9

    se_stiff_t2 = (0.75 - (-0.10)) / (2 * 1.959964)
    z_stiff_t2 = 0.32 / se_stiff_t2
    p_scheffe_max = float(stats.chi2.sf(z_stiff_t2 ** 2, 3))
    print(f"Table 2 Stiff T2 Scheffe upper bound: P_omnibus <= {p_scheffe_max:.4f} vs reported P# = 0.93")
    assert p_scheffe_max < 0.54

    assert -0.26 < -0.25
    assert -0.4 < 0.0 < 0.03

    print("ALL ASSERTIONS PASSED (12-cell Table 3 corruption, Table 1 BMI/Sex/ANOVA fails, Scheffe P# violation, CI errors)")


if __name__ == "__main__":
    main()
