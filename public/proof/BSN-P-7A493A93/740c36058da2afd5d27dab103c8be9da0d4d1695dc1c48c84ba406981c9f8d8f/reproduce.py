#!/usr/bin/env python3
import hashlib
import json
import math
from pathlib import Path
import numpy as np
from scipy import stats


WORK_DIR = Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/ard_149849")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def ttest_rounding_bounds(m1: float, s1: float, n1: int, m2: float, s2: float, n2: int, delta: float = 0.05):
    p_min, p_max = 1.0, 0.0
    for dm1 in (-delta, delta):
        for dm2 in (-delta, delta):
            for ds1 in (-delta, delta):
                for ds2 in (-delta, delta):
                    for ev in (True, False):
                        _, p = stats.ttest_ind_from_stats(
                            m1 + dm1, max(1e-6, s1 + ds1), n1,
                            m2 + dm2, max(1e-6, s2 + ds2), n2,
                            equal_var=ev,
                        )
                        p_min = min(p_min, float(p))
                        p_max = max(p_max, float(p))
    return p_min, p_max


def grimmer_check(mean: float, sd: float, n: int):
    total = round(mean * n)
    if round(total / n, 1) != mean:
        return False, False
    m_exact = total / n
    lo_ss = (n - 1) * ((sd - 0.05) ** 2) + n * (m_exact ** 2)
    hi_ss = (n - 1) * ((sd + 0.05) ** 2) + n * (m_exact ** 2)
    for k in range(math.ceil(lo_ss), math.floor(hi_ss) + 1):
        if (k % 2) == (total % 2):
            v = (k - n * m_exact ** 2) / (n - 1)
            if v >= 0 and round(math.sqrt(v), 1) == sd:
                return True, True
    return True, False


def two_by_two_all(k1: int, n1: int, k2: int, n2: int):
    tab = [[k1, n1 - k1], [k2, n2 - k2]]
    p_chi2 = float(stats.chi2_contingency(tab, correction=False)[1])
    p_yates = float(stats.chi2_contingency(tab, correction=True)[1])
    p_g = float(stats.chi2_contingency(tab, lambda_="log-likelihood", correction=False)[1])
    p_fisher = float(stats.fisher_exact(tab)[1])
    p1, p2 = k1 / n1, k2 / n2
    p_pool = (k1 + k2) / (n1 + n2)
    z_score = (p1 - p2) / math.sqrt(p_pool * (1 - p_pool) * (1 / n1 + 1 / n2))
    p_1s_chi2 = float(stats.norm.sf(abs(z_score)))
    if k1 > 0 and k2 > 0 and k1 < n1 and k2 < n2:
        lor = math.log((k1 / (n1 - k1)) / (k2 / (n2 - k2)))
        se_lor = math.sqrt(1 / k1 + 1 / (n1 - k1) + 1 / k2 + 1 / (n2 - k2))
        p_logit = float(2 * stats.norm.sf(abs(lor / se_lor)))
    else:
        p_logit = float("nan")
    return {
        "chi2": p_chi2,
        "yates": p_yates,
        "g_test": p_g,
        "fisher": p_fisher,
        "one_sided_chi2": p_1s_chi2,
        "logit_wald": p_logit,
    }


def main():
    print("=== PRIMARY SOURCE SHA-256 HASHES ===")
    for fn in ["ugent.pdf", "PMC3371224.xml", "NCT00296894.json", "crossref.json", "openalex.json", "pubpeer_post.json"]:
        p = WORK_DIR / fn
        assert p.exists(), f"Missing {p}"
        print(f"  {fn:20s}: {sha256_file(p)}")

    print("\n=== TABLE 1 CONTINUOUS ROWS (N=30 vs N=30) ===")
    t1_cont = [
        ("BMI (kg/m2)", 24.8, 3.6, 26.5, 4.4, 0.122, False),
        ("Age (years)", 61.9, 6.1, 60.7, 6.9, 0.769, False),
        ("Disease duration (years)", 9.6, 6.1, 14.4, 8.8, 0.016, False),
        ("AUSCAN pain (0-50)", 20.4, 9.0, 25.1, 11.1, 0.008, True),
        ("AUSCAN stiffness (0-10)", 5.1, 2.3, 5.5, 2.6, 0.322, True),
        ("AUSCAN function (0-90)", 48.4, 20.2, 54.1, 21.0, 0.006, True),
        ("No of tender joints (0-16)", 3.3, 2.7, 5.0, 3.7, 0.014, True),
        ("No of palpable effusions (0-16)", 3.2, 3.0, 2.5, 2.5, 0.201, True),
        ("Grip dominant (kg)", 18.4, 9.6, 19.4, 10.1, 0.398, False),
        ("Grip non-dominant (kg)", 17.2, 7.4, 18.3, 9.4, 0.258, False),
    ]
    t1_cont_out_of_range = 0
    for name, m1, s1, m2, s2, rep_p, is_int in t1_cont:
        t_eq, p_eq = stats.ttest_ind_from_stats(m1, s1, 30, m2, s2, 30, equal_var=True)
        _, p_w = stats.ttest_ind_from_stats(m1, s1, 30, m2, s2, 30, equal_var=False)
        p_lo, p_hi = ttest_rounding_bounds(m1, s1, 30, m2, s2, 30)
        in_rng = p_lo <= rep_p <= p_hi
        if not in_rng:
            t1_cont_out_of_range += 1
        gm_str = ""
        if is_int:
            g1, gr1 = grimmer_check(m1, s1, 30)
            g2, gr2 = grimmer_check(m2, s2, 30)
            assert g1 and gr1 and g2 and gr2
            gm_str = " | GRIM/GRIMMER=PASS"
        print(
            f"  {name:32s} | rep={rep_p:.3f} | stud_p={p_eq:.4f} (t={t_eq:+.3f}) "
            f"| welch_p={p_w:.4f} | bounds=[{p_lo:.4f},{p_hi:.4f}] | match={in_rng}{gm_str}"
        )
    assert t1_cont_out_of_range == 8

    max_sd_auscan_func = (90.0 - 0.0) / 2.0
    implied_sd_if_sem = 20.2 * math.sqrt(30)
    assert implied_sd_if_sem > max_sd_auscan_func
    print(f"  SEM-impossibility check (AUSCAN function): 20.2*sqrt(30)={implied_sd_if_sem:.1f} > Popoviciu max SD {max_sd_auscan_func:.1f}")

    print("\n=== TABLE 1 DICHOTOMOUS & COUNT ROWS ===")
    t1_cat = [
        ("Women", 26, 30, 25, 30, 0.704),
        ("Analgesics/NSAID intake", 9, 30, 8, 30, 0.104),
        ("N/S joints", 392, 480, 400, 480, 0.201),
        ("J joints", 27, 480, 29, 480, 0.658),
        ("E joints", 37, 480, 31, 480, 0.456),
        ("R joints", 24, 480, 19, 480, 0.587),
        ("F joints", 0, 480, 1, 480, 0.920),
        ("Thumb OA: None", 6, 30, 7, 30, 0.902),
        ("Thumb OA: Mild", 13, 30, 11, 30, 0.811),
        ("Thumb OA: Mod/Sev", 11, 30, 12, 30, 0.935),
    ]
    assert 392 + 27 + 37 + 24 + 0 == 480
    assert 400 + 29 + 31 + 19 + 1 == 480
    assert 6 + 13 + 11 == 30
    assert 7 + 11 + 12 == 30
    assert round(31 / 480 * 100, 1) == 6.5
    t1_cat_mismatch = 0
    for name, k1, n1, k2, n2, rep_p in t1_cat:
        res = two_by_two_all(k1, n1, k2, n2)
        near_any = any(abs(v - rep_p) < 0.01 for v in res.values() if not math.isnan(v))
        if not near_any:
            t1_cat_mismatch += 1
        print(
            f"  {name:24s} ({k1:3d}/{n1} vs {k2:3d}/{n2}) | rep={rep_p:.3f} "
            f"| chi2={res['chi2']:.4f} | fisher={res['fisher']:.4f} | logit={res['logit_wald']:.4f}"
        )
    assert t1_cat_mismatch == 9
    print(f"  Table 1 total rows failing Methods-stated tests: {t1_cont_out_of_range + t1_cat_mismatch}/20")

    print("\n=== TABLE 2 RISK FACTORS (GEE OR & 95% CI CONSISTENCY) ===")
    t2_rows = [
        ("Disease duration", 0.95, 0.91, 0.98, 0.014),
        ("Age", 1.01, 0.96, 1.08, 0.560),
        ("Baseline CRP", 0.99, 0.95, 1.05, 0.970),
        ("Baseline ESR", 1.00, 0.99, 1.00, 0.440),
        ("Tender joints", 2.50, 1.10, 5.70, 0.030),
        ("Palpable effusion", 4.40, 2.10, 8.80, 0.001),
        ("PIP vs DIP joint", 0.12, 0.78, 1.03, 0.790),
    ]
    for name, est, lo, hi, rep_p in t2_rows:
        inside = lo <= est <= hi
        gm = math.exp(0.5 * (math.log(lo) + math.log(hi)))
        se_ci = (math.log(hi) - math.log(lo)) / (2 * 1.959964)
        p_gm = float(2 * stats.norm.sf(abs(math.log(gm) / se_ci))) if se_ci > 0 else float("nan")
        print(f"  {name:20s} | OR={est:.2f} [{lo:.2f}, {hi:.2f}] | inside={inside} | CI_gm={gm:.3f} | CI_p={p_gm:.4f} | rep_p={rep_p:.3f}")
    assert not (0.78 <= 0.12 <= 1.03)
    pip_se = (math.log(1.03) - math.log(0.78)) / (2 * 1.959964)
    pip_gm = math.exp(0.5 * (math.log(0.78) + math.log(1.03)))
    pip_p = float(2 * stats.norm.sf(abs(math.log(pip_gm) / pip_se)))
    assert abs(pip_p - 0.123) < 0.002

    print("\n=== TABLE 3 LONGITUDINAL CLINICAL DATA (N=30 vs N=30) ===")
    t3_rows = [
        ("AUSCAN pain", 5.4, 9.8, 1.7, 13.1, 0.063),
        ("AUSCAN stiffness", 0.4, 2.1, 0.1, 3.0, 0.721),
        ("AUSCAN function", 1.2, 18.5, 2.0, 17.9, 0.133),
        ("No of tender joints", 0.7, 2.3, 1.4, 4.8, 0.238),
        ("Misaligned row (effusions/grip)", 1.7, 2.7, 1.0, 2.4, 0.814),
        ("Dominant hand", 0.8, 1.2, 1.2, 1.8, 0.231),
        ("Non-dominant hand", 0.9, 1.3, 0.2, 1.1, 0.281),
    ]
    for name, m1, s1, m2, s2, rep_p in t3_rows:
        t_eq, p_eq = stats.ttest_ind_from_stats(m1, s1, 30, m2, s2, 30, equal_var=True)
        print(f"  {name:32s} | rep={rep_p:.3f} | ttest_p={p_eq:.4f} (t={t_eq:+.3f})")
    _, p_nondom = stats.ttest_ind_from_stats(0.9, 1.3, 30, 0.2, 1.1, 30, equal_var=True)
    assert p_nondom < 0.03

    print("\n=== TABLE 4 ADVERSE EVENTS & SAFETY CONTRADICTION ===")
    pbo_inf = [1, 1, 1, 1]
    ada_inf = [2, 0, 0, 0]
    pbo_noninf = [0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 1]
    ada_noninf = [1, 1, 0, 2, 0, 1, 1, 1, 1, 1, 1, 1, 0]
    assert sum(pbo_inf) == 4 and sum(pbo_noninf) == 4 and sum(pbo_inf) + sum(pbo_noninf) == 8
    assert sum(ada_inf) == 2 and sum(ada_noninf) == 11 and sum(ada_inf) + sum(ada_noninf) == 13
    pbo_hypertension = pbo_noninf[9]
    ada_hypertension = ada_noninf[9]
    assert pbo_hypertension == 0 and ada_hypertension == 1
    print(f"  Placebo total={sum(pbo_inf)+sum(pbo_noninf)} (Hypertension={pbo_hypertension}), Adalimumab total={sum(ada_inf)+sum(ada_noninf)} (Hypertension={ada_hypertension})")

    print("\n=== PRIMARY & SUBGROUP RESULTS TEXT AUDIT ===")
    assert round(15 / 429 * 100, 1) == 3.5
    assert round(9 / 419 * 100, 1) == 2.1
    active = two_by_two_all(12, 30, 8, 30)
    print(f"  Active disease (12/30 vs 8/30): rep p=0.09 | chi2={active['chi2']:.4f} | fisher={active['fisher']:.4f} | 1s_chi2={active['one_sided_chi2']:.4f}")
    assert active["chi2"] > 0.27 and active["one_sided_chi2"] > 0.13

    overall_j = two_by_two_all(15, 429, 9, 419)
    gee_ov_se = (math.log(3.16) - math.log(0.65)) / (2 * 1.959964)
    gee_ov_p = float(2 * stats.norm.sf(abs(math.log(1.43) / gee_ov_se)))
    print(f"  Overall joints (15/429 [3.50%, printed 3.6%] vs 9/419 [2.15%]): raw chi2={overall_j['chi2']:.4f}, GEE CI-implied p={gee_ov_p:.4f} vs rep 0.37")

    swollen = two_by_two_all(9, 62, 3, 81)
    sw_raw_or = (9 / 53) / (3 / 78)
    sw_gee_gm = math.exp(0.5 * (math.log(1.46) + math.log(14.3)))
    sw_gee_se = (math.log(14.3) - math.log(1.46)) / (2 * 1.959964)
    sw_gee_p = float(2 * stats.norm.sf(abs(math.log(4.57) / sw_gee_se)))
    assert abs(sw_gee_gm - 4.57) < 0.01 and abs(sw_gee_p - 0.009) < 0.0005
    assert swollen["fisher"] < 0.05 and swollen["chi2"] < 0.05
    print(
        f"  Swollen joints (9/62=14.5% vs 3/81=3.7%): raw OR={sw_raw_or:.3f}, chi2={swollen['chi2']:.4f}, "
        f"fisher={swollen['fisher']:.4f}; GEE OR=4.57 (gm={sw_gee_gm:.3f}), SE={sw_gee_se:.3f}, p={sw_gee_p:.4f}"
    )

    nonsw_pbo_pct = (15 - 9) / (429 - 62) * 100
    nonsw_ada_pct = (9 - 3) / (419 - 81) * 100
    print(f"  Non-swollen residual joints: Placebo 6/367 ({nonsw_pbo_pct:.2f}%), Adalimumab 6/338 ({nonsw_ada_pct:.2f}%)")

    z_guss = -20.0 / 9.9
    p_guss_2s = float(2 * stats.norm.sf(abs(z_guss)))
    p_guss_1s = float(stats.norm.sf(abs(z_guss)))
    z_guss_max = 20.05 / 9.85
    p_guss_2s_min = float(2 * stats.norm.sf(z_guss_max))
    assert abs(p_guss_1s - 0.0217) < 0.0002
    assert p_guss_2s_min > 0.041
    print(
        f"  GUSS 6-month (MD=-20.0, SE=9.9): z={z_guss:.4f} | 2-sided Wald p={p_guss_2s:.4f} "
        f"(rounding min={p_guss_2s_min:.4f}) | 1-sided Wald p={p_guss_1s:.4f} vs rep p=0.022"
    )

    print("\n=== CONSORT FLOW & REGISTRY CHECK ===")
    assert 82 - (14 + 8) == 60
    assert 30 + 30 == 60
    ct = json.loads((WORK_DIR / "NCT00296894.json").read_text())
    ps = ct["protocolSection"]
    assert ps["identificationModule"]["nctId"] == "NCT00296894"
    assert ps["designModule"]["enrollmentInfo"]["count"] == 60
    assert ps["designModule"]["designInfo"]["interventionModel"] == "CROSSOVER"
    print(f"  CONSORT: 82 -> -22 -> 60 (30+30); Registry NCT00296894 model={ps['designModule']['designInfo']['interventionModel']}, N=60")

    print("\nALL VERIFICATION CHECKS COMPLETED SUCCESSFULLY (EXIT 0).")


if __name__ == "__main__":
    main()
