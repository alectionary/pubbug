#!/usr/bin/env python3
import math


def fisher_two_sided(a: int, b: int, c: int, d: int) -> float:
    n = a + b + c + d
    r1, r2 = a + b, c + d
    c1 = a + c

    def hyper(k: int) -> float:
        return math.comb(r1, k) * math.comb(r2, c1 - k) / math.comb(n, c1)

    p_obs = hyper(a)
    lo = max(0, c1 - r2)
    hi = min(r1, c1)
    return sum(hyper(k) for k in range(lo, hi + 1) if hyper(k) <= p_obs + 1e-12)


def pearson_chi2(a: int, b: int, c: int, d: int, yates: bool = False) -> tuple[float, float]:
    n = a + b + c + d
    r1, r2, c1, c2 = a + b, c + d, a + c, b + d
    num = abs(a * d - b * c) - (n / 2.0 if yates else 0.0)
    num = max(0.0, num)
    chi2 = n * (num ** 2) / (r1 * r2 * c1 * c2)
    p = math.erfc(math.sqrt(chi2 / 2.0))
    return chi2, p


def welch_t_z(m1: float, s1: float, n1: int, m2: float, s2: float, n2: int, is_sem: bool = False) -> tuple[float, float]:
    se1 = s1 if is_sem else s1 / math.sqrt(n1)
    se2 = s2 if is_sem else s2 / math.sqrt(n2)
    t = (m1 - m2) / math.sqrt(se1 ** 2 + se2 ** 2)
    return t, abs(t)


def main() -> None:
    p_pod_fisher = fisher_two_sided(2, 33, 6, 27)
    chi2_pod, p_pod_chi2 = pearson_chi2(2, 33, 6, 27, yates=False)
    _, p_pod_yates = pearson_chi2(2, 33, 6, 27, yates=True)
    print(f"Table 3 POD (2/35 vs 6/33, printed P<0.05): Fisher p={p_pod_fisher:.4f}, Pearson chi2={chi2_pod:.3f} p={p_pod_chi2:.4f}, Yates p={p_pod_yates:.4f}")
    assert p_pod_fisher > 0.14 and p_pod_chi2 > 0.11 and p_pod_yates > 0.22

    p_pru_fisher = fisher_two_sided(8, 27, 2, 31)
    chi2_pru, p_pru_chi2 = pearson_chi2(8, 27, 2, 31, yates=False)
    _, p_pru_yates = pearson_chi2(8, 27, 2, 31, yates=True)
    print(f"Table 3 Pruritus (8/35 vs 2/33, printed P<0.05): Fisher p={p_pru_fisher:.4f}, Pearson chi2={chi2_pru:.3f} p={p_pru_chi2:.4f}, Yates p={p_pru_yates:.4f}")
    assert p_pru_fisher > 0.08 and p_pru_chi2 > 0.05 and p_pru_yates > 0.10

    mmse_s_max_sd = math.sqrt((36.0 / 35.0) * (30.0 - 28.35) * 28.35)
    mmse_s_sem_to_sd = 2.05 * math.sqrt(36.0)
    mmse_m_max_sd = math.sqrt((38.0 / 37.0) * (30.0 - 26.75) * 26.75)
    mmse_m_sem_to_sd = 2.35 * math.sqrt(38.0)
    print(f"Table 1 MMSE Bhatia-Davis max SD on [0,30]: Group S max={mmse_s_max_sd:.2f} vs SEM-implied>={mmse_s_sem_to_sd:.2f}; Group M max={mmse_m_max_sd:.2f} vs SEM-implied>={mmse_m_sem_to_sd:.2f}")
    assert mmse_s_sem_to_sd > mmse_s_max_sd and mmse_m_sem_to_sd > mmse_m_max_sd

    t_bmi_sd, _ = welch_t_z(28.6, 0.3, 38, 27.2, 0.2, 36, is_sem=False)
    t_bmi_sem, _ = welch_t_z(28.6, 0.3, 38, 27.2, 0.2, 36, is_sem=True)
    t_mmse_sd, _ = welch_t_z(26.8, 2.4, 38, 28.4, 2.1, 36, is_sem=False)
    print(f"Table 1 BMI (28.6+/-0.3 vs 27.2+/-0.2): t_SD={t_bmi_sd:.2f}, t_SEM={t_bmi_sem:.2f} (p=0.00025)")
    print(f"Table 1 MMSE as required SD (26.8+/-2.4 vs 28.4+/-2.1): t={t_mmse_sd:.3f} (p=0.0032)")
    assert abs(t_bmi_sd) > 23.0 and abs(t_bmi_sem) > 3.8 and abs(t_mmse_sd) > 3.0

    print("ALL XU ET AL. (2022) BMC ANESTHESIOLOGY CHECKS PASSED.")


if __name__ == "__main__":
    main()
