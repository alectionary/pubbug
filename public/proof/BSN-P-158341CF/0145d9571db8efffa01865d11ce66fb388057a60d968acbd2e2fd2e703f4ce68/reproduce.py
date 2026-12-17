import math
from pathlib import Path
import numpy as np
import pymupdf
from scipy import stats


def fisher_rxc_mc(table, n_sim=20000, seed=42):
    rng = np.random.default_rng(seed)
    table = np.asarray(table, dtype=int)
    rsums = table.sum(axis=1)
    csums = table.sum(axis=0)
    obs_lp = -sum(math.lgamma(int(x) + 1) for x in table.ravel())
    labels = np.repeat(np.arange(len(rsums)), rsums)
    c_end = np.cumsum(csums)
    c_start = np.concatenate([[0], c_end[:-1]])
    hits = 0
    for _ in range(n_sim):
        perm = rng.permutation(labels)
        sim = np.zeros_like(table)
        for j in range(len(csums)):
            sim[:, j] = np.bincount(perm[c_start[j]:c_end[j]], minlength=len(rsums))
        lp = -sum(math.lgamma(int(x) + 1) for x in sim.ravel())
        if lp <= obs_lp + 1e-12:
            hits += 1
    return hits / n_sim


def sample_bezier(p0, p1, p2, p3, k=30):
    t = np.linspace(0.0, 1.0, k)
    x = (1 - t) ** 3 * p0.x + 3 * (1 - t) ** 2 * t * p1.x + 3 * (1 - t) * t ** 2 * p2.x + t ** 3 * p3.x
    y = (1 - t) ** 3 * p0.y + 3 * (1 - t) ** 2 * t * p1.y + 3 * (1 - t) * t ** 2 * p2.y + t ** 3 * p3.y
    return x, y


def main():
    base = Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/jnm_20079")
    pdf_path = base / "PMC7547201.1.pdf"
    ns = np.array([28, 25, 25], dtype=float)
    n_total = int(ns.sum())
    assert n_total == 78

    print("=== TABLE 1: POOLED MEANS, POOLED SDS, AND BASELINE TESTS ===")
    t1_cont = [
        ("Age (yr)", [37.8, 36.6, 36.0], [7.9, 8.4, 8.5], 36.0, 9.0, 0.460),
        ("Weight (kg)", [72.2, 73.0, 73.4], [11.8, 15.8, 13.0], 72.8, 13.4, 0.950),
        ("BMI (kg/m2)", [26.6, 27.2, 26.8], [4.2, 5.1, 4.5], 26.9, 4.5, 0.850),
        ("Duration of depression (yr)", [1.3, 1.5, 1.4], [1.8, 1.7, 1.8], 1.8, 1.8, 0.661),
        ("Duration of antidepressant therapy (yr)", [1.3, 2.1, 1.5], [4.5, 3.9, 4.1], 1.6, 4.2, 0.960),
    ]
    t1_results = {}
    for name, means, sds, rep_m, rep_sd, rep_p in t1_cont:
        m = np.array(means, dtype=float)
        s = np.array(sds, dtype=float)
        pm = float(np.sum(ns * m) / n_total)
        ssw = float(np.sum((ns - 1.0) * s ** 2))
        ssb = float(np.sum(ns * (m - pm) ** 2))
        psd = math.sqrt((ssw + ssb) / (n_total - 1))
        f_stat = (ssb / 2.0) / (ssw / (n_total - 3))
        p_val = float(stats.f.sf(f_stat, 2, n_total - 3))
        m_lo = float(np.sum(ns * (m - 0.05)) / n_total)
        m_hi = float(np.sum(ns * (m + 0.05)) / n_total)
        sd_lo = math.sqrt(float(np.sum((ns - 1.0) * np.maximum(0.0, s - 0.05) ** 2)) / (n_total - 1))
        sd_hi = math.sqrt((float(np.sum((ns - 1.0) * (s + 0.05) ** 2)) + float(np.sum(ns * (np.abs(m - pm) + 0.1) ** 2))) / (n_total - 1))
        t1_results[name] = (pm, psd, f_stat, p_val)
        print(
            f"{name:40s} | rep={rep_m:.1f} +/- {rep_sd:.1f} (P={rep_p:.3f}) | "
            f"exact={pm:.4f} [{m_lo:.3f},{m_hi:.3f}] +/- {psd:.4f} [{sd_lo:.3f},{sd_hi:.3f}] | ANOVA F={f_stat:.4f}, P={p_val:.4f}"
        )

    assert t1_results["Age (yr)"][0] > 36.8
    assert t1_results["Age (yr)"][1] < 8.25
    assert t1_results["Duration of depression (yr)"][0] < 1.45
    gm_dep = math.exp(float(np.sum(ns * np.log([1.3, 1.5, 1.4])) / n_total))
    assert gm_dep < 1.45
    print(f"Duration of depression geometric mean = {gm_dep:.4f} (reported Total = 1.8 -> IMPOSSIBLE)")

    sex_tbl = np.array([[20, 20, 15], [8, 5, 10]])
    chi2_sex, p_sex, _, _ = stats.chi2_contingency(sex_tbl, correction=False)
    p_sex_ffh = fisher_rxc_mc(sex_tbl)
    print(f"Sex 2x3: chi2={chi2_sex:.4f}, asymp P={p_sex:.4f}, Fisher exact P={p_sex_ffh:.4f} (reported P=0.490)")

    meds4 = np.array([[5, 1, 8], [9, 4, 2], [8, 14, 8], [4, 5, 6]])
    meds5 = np.vstack([meds4, [2, 1, 1]])
    chi2_m4, p_m4, _, _ = stats.chi2_contingency(meds4, correction=False)
    chi2_m5, p_m5, _, _ = stats.chi2_contingency(meds5, correction=False)
    p_m4_ffh = fisher_rxc_mc(meds4)
    p_m5_ffh = fisher_rxc_mc(meds5)
    assert int(meds4.sum()) == 74
    assert p_m4 < 0.05 and p_m4_ffh < 0.05
    print(f"Antidepressants 4x3 (n=74): chi2={chi2_m4:.4f}, asymp P={p_m4:.4f}, Fisher exact P={p_m4_ffh:.4f} (reported P=0.211)")
    print(f"Antidepressants 5x3 (n=78): chi2={chi2_m5:.4f}, asymp P={p_m5:.4f}, Fisher exact P={p_m5_ffh:.4f} (reported P=0.211)")

    bdi_t1 = [(17.6, 14.2, 21.5, 28), (19.7, 15.9, 24.0, 25), (18.2, 14.3, 22.5, 25)]
    sm_list, ssd_list = [], []
    for m, lo, hi, n in bdi_t1:
        sm = math.sqrt(m)
        se = (math.sqrt(hi) - math.sqrt(lo)) / (2.0 * stats.t.ppf(0.975, n - 1))
        sm_list.append(sm)
        ssd_list.append(se * math.sqrt(n))
    sm_arr = np.array(sm_list)
    ssd_arr = np.array(ssd_list)
    pooled_sm = float(np.sum(ns * sm_arr) / n_total)
    pooled_ssd = math.sqrt(float((np.sum((ns - 1.0) * ssd_arr ** 2) + np.sum(ns * (sm_arr - pooled_sm) ** 2)) / (n_total - 1)))
    t77 = float(stats.t.ppf(0.975, n_total - 1))
    bdi_ci_lo = (pooled_sm - t77 * pooled_ssd / math.sqrt(n_total)) ** 2
    bdi_ci_hi = (pooled_sm + t77 * pooled_ssd / math.sqrt(n_total)) ** 2
    print(f"Table 1 Total BDI expected = {pooled_sm**2:.2f} (95% CI {bdi_ci_lo:.2f}-{bdi_ci_hi:.2f}) vs reported 18.5 (3.9-22.8)")
    assert 3.9 < bdi_ci_lo - 10.0

    print("\n=== TABLE 2 & TABLE 3: PRIMARY OUTCOME (SERUM BDNF) ===")
    bdnf_base = [(0.392, 0.346, 0.445, 28), (0.425, 0.367, 0.492, 25), (0.483, 0.419, 0.558, 25)]
    bdnf_end = [(0.483, 0.424, 0.548, 28), (0.389, 0.335, 0.453, 25), (0.467, 0.401, 0.542, 25)]

    def log_anova(label, triples):
        lm = np.array([math.log(m) for m, _, _, _ in triples])
        lsd = np.array([(math.log(hi) - math.log(lo)) / (2.0 * stats.t.ppf(0.975, n - 1)) * math.sqrt(n) for _, lo, hi, n in triples])
        pm = float(np.sum(ns * lm) / n_total)
        ssw = float(np.sum((ns - 1.0) * lsd ** 2))
        ssb = float(np.sum(ns * (lm - pm) ** 2))
        f_val = (ssb / 2.0) / (ssw / (n_total - 3))
        p_val = float(stats.f.sf(f_val, 2, n_total - 3))
        print(f"{label:15s}: log-ANOVA F(2,75)={f_val:.4f}, P={p_val:.4f}, log-SDs={[round(x, 4) for x in lsd]}")
        return lm, lsd, p_val

    lm_b, lsd_b, p_b = log_anova("BDNF Baseline", bdnf_base)
    lm_e, lsd_e, p_e = log_anova("BDNF Endpoint", bdnf_end)
    assert abs(p_b - 0.090) < 0.001

    pla_mean, pla_lo, pla_hi = 0.009, -0.047, -0.039
    assert pla_mean > pla_hi
    sd_pla_lit = (pla_hi - pla_lo) / (2.0 * stats.t.ppf(0.975, 24)) * math.sqrt(25)
    sd_pro_chg = (0.134 - 0.056) / (2.0 * stats.t.ppf(0.975, 27)) * math.sqrt(28)
    sd_pre_chg = (-0.010 - (-0.096)) / (2.0 * stats.t.ppf(0.975, 24)) * math.sqrt(25)
    print(f"Placebo delta-BDNF: mean={pla_mean:+.3f} OUTSIDE CI [{pla_lo:+.3f}, {pla_hi:+.3f}] (literal implied SD={sd_pla_lit:.4f})")
    print(f"Even flipping upper bound to +0.039 gives midpoint {(-0.047 + 0.039)/2:+.4f} != +0.009")

    m_chg = np.array([0.095, -0.056, 0.009])
    s_chg_wide = np.array([sd_pro_chg, sd_pre_chg, 0.178])
    pm_c = float(np.sum(ns * m_chg) / n_total)
    ssw_c = float(np.sum((ns - 1.0) * s_chg_wide ** 2))
    ssb_c = float(np.sum(ns * (m_chg - pm_c) ** 2))
    f_c = (ssb_c / 2.0) / (ssw_c / 75.0)
    p_c = float(stats.f.sf(f_c, 2, 75))
    msw_c = ssw_c / 75.0
    t_pro_pla = (m_chg[0] - m_chg[2]) / math.sqrt(msw_c * (1.0 / 28.0 + 1.0 / 25.0))
    p_pro_pla = float(2.0 * stats.t.sf(abs(t_pro_pla), 75))
    assert p_c < 0.001 and p_pro_pla < 0.05
    print(f"Sensitivity ANOVA on delta-BDNF with wide Placebo SD=0.178: F(2,75)={f_c:.3f}, P={p_c:.6f}; Pro vs Pla P={p_pro_pla:.4f}")

    print("Table 3 Morris d_ppc2 check on log-BDNF:")
    for (i, j), label, rep_d in [((0, 1), "Pro vs Pre", 0.87), ((0, 2), "Pro vs Pla", 0.68), ((1, 2), "Pre vs Pla", -0.12)]:
        sp_b = math.sqrt(((ns[i] - 1) * lsd_b[i] ** 2 + (ns[j] - 1) * lsd_b[j] ** 2) / (ns[i] + ns[j] - 2))
        d_val = ((lm_e[i] - lm_b[i]) - (lm_e[j] - lm_b[j])) / sp_b
        print(f"  {label}: Morris d_ppc2={d_val:+.3f} vs reported {rep_d:+.2f}")

    print("\n=== TABLE 4 & TABLE 5: BDI SCORES AND MORRIS d_ppc2 ===")
    mb = np.array([17.6, 19.7, 18.2])
    me = np.array([9.8, 14.1, 15.9])
    sb = np.array([9.9, 10.3, 10.4])
    se = np.array([8.0, 13.5, 12.7])
    md = np.array([-7.5, -4.7, -2.1])
    sd_d = np.array([7.8, 8.6, 6.7])
    for i, grp in enumerate(["Probiotic", "Prebiotic", "Placebo"]):
        var_sqrt_b = sb[i] ** 2 / (4.0 * mb[i])
        var_sqrt_e = se[i] ** 2 / (4.0 * me[i])
        print(f"  {grp:10s}: End-Base={me[i]-mb[i]:+.1f}, rep delta={md[i]:+.1f}, delta Var(sqrt) approx={var_sqrt_e - var_sqrt_b:+.2f}")
    for (i, j), label, rep_d in [((0, 1), "Pro vs Pre", -0.22), ((0, 2), "Pro vs Pla", -0.53), ((1, 2), "Pre vs Pla", -0.28)]:
        sp_b = math.sqrt(((ns[i] - 1) * sb[i] ** 2 + (ns[j] - 1) * sb[j] ** 2) / (ns[i] + ns[j] - 2))
        d_val = ((me[i] - mb[i]) - (me[j] - mb[j])) / sp_b
        print(f"  Table 5 {label}: Morris d_ppc2={d_val:+.3f} vs reported {rep_d:+.2f}")

    print("\n=== CORRELATION P-VALUES (TEXT & FIGURE CAPTION) ===")
    for grp, r_val, n_val, rep_p in [("Probiotic", -0.79, 28, "<0.001"), ("Prebiotic", -0.19, 25, "0.190"), ("Placebo", -0.69, 25, "0.001")]:
        t_r = r_val * math.sqrt((n_val - 2) / (1.0 - r_val ** 2))
        p2 = float(2.0 * stats.t.sf(abs(t_r), n_val - 2))
        p1 = p2 / 2.0
        p2_lo = float(2.0 * stats.t.sf(abs((r_val - 0.005) * math.sqrt((n_val - 2) / (1.0 - (r_val - 0.005) ** 2))), n_val - 2))
        p2_hi = float(2.0 * stats.t.sf(abs((r_val + 0.005) * math.sqrt((n_val - 2) / (1.0 - (r_val + 0.005) ** 2))), n_val - 2))
        print(f"  {grp:10s} (n={n_val}, r={r_val:+.2f}, rep P={rep_p:6s}): exact 2-sided P={p2:.6f} (bounds [{min(p2_lo,p2_hi):.6f}, {max(p2_lo,p2_hi):.6f}]), 1-sided P={p1:.6f}")
        if grp == "Prebiotic":
            assert min(p2_lo, p2_hi) > 0.34
        if grp == "Placebo":
            assert max(p2_lo, p2_hi) < 0.0002

    print("\n=== SUPPLEMENTARY TABLES 1 & 2: SCHEFFE BOUND VIOLATIONS ===")
    scheffe_cases = [
        ("Cholesterol", "Pro vs Pla", 0.720, 0.041),
        ("Energy (kcal)", "Pre vs Pla", 0.120, 0.020),
        ("Energy (kcal)", "Pro vs Pre", 0.120, 0.040),
        ("Selenium", "Pro vs Pre", 0.220, 0.030),
    ]
    for var, pair, p_omni, p_pair in scheffe_cases:
        f_omni = float(stats.f.isf(p_omni, 2, 74))
        t_pair = float(stats.t.isf(p_pair / 2.0, 74))
        ratio = (t_pair ** 2) / (2.0 * f_omni)
        assert ratio > 1.0
        print(f"  {var:15s} ({pair}): omni P={p_omni:.3f} (2F={2*f_omni:.4f}) vs pair P={p_pair:.3f} (t^2={t_pair**2:.4f}) -> {ratio:.2f}x Scheffe bound")

    print("\n=== PAGE 8 VECTOR FIGURE AUDIT ===")
    doc = pymupdf.open(str(pdf_path))
    p8 = doc[7]
    x0_left, dx = 227.898, 4.6228
    x0_right = 485.851
    y0_top, dy = 153.720, 141.732
    y0_bot = 310.671
    groups = {"Probiotic": [], "Prebiotic": [], "Placebo": [], "Total": []}
    for d in p8.get_drawings():
        r = d["rect"]
        if 3.4 < r.width < 4.0 and 3.4 < r.height < 4.0 and d.get("fill") is not None and d.get("color") is not None:
            cx, cy = (r.x0 + r.x1) / 2.0, (r.y0 + r.y1) / 2.0
            if cx < 300 and cy < 230:
                g, x0, y0 = "Probiotic", x0_left, y0_top
            elif cx >= 300 and cy < 230:
                g, x0, y0 = "Prebiotic", x0_right, y0_top
            elif cx < 300 and cy >= 230:
                g, x0, y0 = "Placebo", x0_left, y0_bot
            else:
                g, x0, y0 = "Total", x0_right, y0_bot
            groups[g].append(((cx - x0) / dx, (y0 - cy) / dy))
    counts = {k: len(v) for k, v in groups.items()}
    print(f"  Extracted vector dot counts: {counts} (sum of 3 arms = {counts['Probiotic'] + counts['Prebiotic'] + counts['Placebo']} vs Total = {counts['Total']}, claimed N = 78)")
    assert counts == {"Probiotic": 18, "Prebiotic": 14, "Placebo": 12, "Total": 51}

    t4_means = {"Probiotic": -7.5, "Prebiotic": -4.7, "Placebo": -2.1, "Total": (-7.5 * 28 - 4.7 * 25 - 2.1 * 25) / 78.0}
    for d in p8.get_drawings():
        r = d["rect"]
        if d.get("fill") is not None and (r.width > 50 or r.height > 20):
            cx, cy = (r.x0 + r.x1) / 2.0, (r.y0 + r.y1) / 2.0
            if cx < 300 and cy < 230:
                g, x0, y0 = "Probiotic", x0_left, y0_top
            elif cx >= 300 and cy < 230:
                g, x0, y0 = "Prebiotic", x0_right, y0_top
            elif cx < 300 and cy >= 230:
                g, x0, y0 = "Placebo", x0_left, y0_bot
            else:
                g, x0, y0 = "Total", x0_right, y0_bot
            segs = []
            for it in d["items"]:
                if it[0] == "l":
                    xs = np.linspace(it[1].x, it[2].x, 20)
                    ys = np.linspace(it[1].y, it[2].y, 20)
                elif it[0] == "c":
                    xs, ys = sample_bezier(it[1], it[2], it[3], it[4], 30)
                else:
                    continue
                segs.append(((xs - x0) / dx, (y0 - ys) / dy))
            xq = t4_means[g]
            ys_at = []
            for sxs, sys in segs:
                for i in range(len(sxs) - 1):
                    if (sxs[i] <= xq <= sxs[i + 1]) or (sxs[i + 1] <= xq <= sxs[i]):
                        if abs(sxs[i + 1] - sxs[i]) > 1e-6:
                            frac = (xq - sxs[i]) / (sxs[i + 1] - sxs[i])
                            ys_at.append(float(sys[i] + frac * (sys[i + 1] - sys[i])))
            hw = (max(ys_at) - min(ys_at)) / 2.0
            mid = (max(ys_at) + min(ys_at)) / 2.0
            print(f"  Drawn CI band [{g:10s}] at x={xq:6.2f}: mid={mid:+.4f}, half_width={hw:.4f}")
            if g == "Placebo":
                sd_imp = hw / (stats.t.ppf(0.975, 23) * math.sqrt((24.0 / 23.0) * (1.0 - 0.69 ** 2)) / 5.0)
                print(f"    Implied Placebo delta-BDNF SD from drawn CI band = {sd_imp:.4f} (vs literal Table 2 CI SD = {sd_pla_lit:.4f}, ratio = {sd_imp/sd_pla_lit:.1f}x)")
                assert sd_imp > 0.15

    print("\nALL AUDIT ASSERTIONS PASSED.")


if __name__ == "__main__":
    main()
