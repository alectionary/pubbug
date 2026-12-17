#!/usr/bin/env python3
import hashlib
import math
import os
import sys
import xlrd
import numpy as np
from scipy import optimize, stats

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_s1_data():
    wb = xlrd.open_workbook(os.path.join(BASE_DIR, "supp", "s015.bin"))
    sh = wb.sheet_by_name("Analysis")
    headers = [str(sh.cell_value(0, c)).strip().replace("\n", "") for c in range(sh.ncols)]
    rows = []
    for r in range(1, sh.nrows):
        d = {"id": r}
        for c, h in enumerate(headers):
            v = sh.cell_value(r, c)
            d[h] = None if v == "" else v
        rows.append(d)
    return headers, rows


def fit_lmm_ml(ids, t_vals, X, y, random_slope=True):
    scale = float(np.std(y))
    ys = y / scale
    uniq = sorted(set(ids))
    groups = []
    for u in uniq:
        idx = [i for i, k in enumerate(ids) if k == u]
        Xi = X[idx]
        yi = ys[idx]
        ti = t_vals[idx]
        Zi = np.column_stack([np.ones(len(idx)), ti]) if random_slope else np.ones((len(idx), 1))
        groups.append((Xi, yi, Zi))
    n_tot = len(ys)
    p = X.shape[1]

    def neg_loglik(theta):
        if np.any(np.abs(theta) > 15):
            return 1e12
        if random_slope:
            l11, l21, l22 = np.exp(theta[0]), theta[1], np.exp(theta[2])
            s2 = np.exp(2.0 * theta[3])
            L = np.array([[l11, 0.0], [l21, l22]])
            G = L @ L.T
        else:
            G = np.array([[np.exp(2.0 * theta[0])]])
            s2 = np.exp(2.0 * theta[1])
        XtVinvX = np.zeros((p, p))
        XtVinvy = np.zeros(p)
        logdet_sum = 0.0
        Vi_list = []
        for Xi, yi, Zi in groups:
            ni = len(yi)
            Vi = Zi @ G @ Zi.T + s2 * np.eye(ni)
            sign, ld = np.linalg.slogdet(Vi)
            if sign <= 0 or not np.isfinite(ld):
                return 1e12
            logdet_sum += ld
            try:
                Vinv = np.linalg.inv(Vi)
            except np.linalg.LinAlgError:
                return 1e12
            Vi_list.append(Vinv)
            XtVinvX += Xi.T @ Vinv @ Xi
            XtVinvy += Xi.T @ Vinv @ yi
        try:
            beta = np.linalg.solve(XtVinvX, XtVinvy)
        except np.linalg.LinAlgError:
            return 1e12
        quad = sum(float((yi - Xi @ beta).T @ Vinv @ (yi - Xi @ beta)) for (Xi, yi, Zi), Vinv in zip(groups, Vi_list))
        return 0.5 * (n_tot * np.log(2 * np.pi) + logdet_sum + quad)

    x0 = np.array([0.0, 0.0, -1.0, -0.5]) if random_slope else np.array([0.0, -0.5])
    res = optimize.minimize(neg_loglik, x0, method="Nelder-Mead", options={"maxiter": 20000, "xatol": 1e-10, "fatol": 1e-10})
    res2 = optimize.minimize(neg_loglik, res.x, method="BFGS")
    theta = res2.x if res2.fun < res.fun else res.x
    if random_slope:
        l11, l21, l22 = np.exp(theta[0]), theta[1], np.exp(theta[2])
        s2 = np.exp(2.0 * theta[3])
        G = np.array([[l11, 0.0], [l21, l22]]) @ np.array([[l11, l21], [0.0, l22]])
    else:
        G = np.array([[np.exp(2.0 * theta[0])]])
        s2 = np.exp(2.0 * theta[1])
    XtVinvX = np.zeros((p, p))
    XtVinvy = np.zeros(p)
    for Xi, yi, Zi in groups:
        ni = len(yi)
        Vi = Zi @ G @ Zi.T + s2 * np.eye(ni)
        Vinv = np.linalg.inv(Vi)
        XtVinvX += Xi.T @ Vinv @ Xi
        XtVinvy += Xi.T @ Vinv @ yi
    inv_xvx = np.linalg.inv(XtVinvX)
    cov_b = inv_xvx * (scale ** 2)
    beta = (inv_xvx @ XtVinvy) * scale
    se = np.sqrt(np.diag(cov_b))
    z = beta / se
    pval = 2.0 * (1.0 - stats.norm.cdf(np.abs(z)))
    zcrit = stats.norm.ppf(0.975)
    return beta, se, z, pval, beta - zcrit * se, beta + zcrit * se


def eular_category(base, end):
    if base is None or end is None:
        return "MISSING"
    imp = base - end
    if end <= 3.2 and imp > 1.2:
        return "Good"
    if (end <= 3.2 and 0.6 < imp <= 1.2) or (3.2 < end <= 5.1 and imp > 0.6) or (end > 5.1 and imp > 1.2):
        return "Moderate"
    return "None"


def main():
    print("=== 0. EVIDENCE SHA-256 HASHES ===")
    evidence_files = [
        "paper.pdf",
        "PMC6742232.xml",
        "supp/s015.bin",
        "supp/s003.bin",
        "supp/s005.bin",
        "supp/s006.bin",
        "supp/s007.bin",
        "supp/s008.bin",
        "supp/s010.bin",
        "supp/s011.bin",
        "supp/s012.bin",
        "supp/s013.bin",
        "supp/s014.bin",
    ]
    for rel in evidence_files:
        p = os.path.join(BASE_DIR, rel)
        assert os.path.exists(p), f"Missing {p}"
        print(f"  {rel:18s}: {sha256_file(p)}")

    headers, rows = load_s1_data()
    ana = [r for r in rows if r["Study Drug"] == "Anakinra"]
    tnf = [r for r in rows if r["Study Drug"] != "Anakinra"]
    assert len(rows) == 39 and len(ana) == 22 and len(tnf) == 17

    print("\n=== 1. V14 TRIGGER 1: TABLE 1 CARLISLE-STOUFFER AUDIT ===")
    t1_cont = [
        ("Age", 62.72, 9.97, 62.86, 9.70, 62.53, 10.60),
        ("DAS28", 5.54, 1.03, 5.43, 1.18, 5.70, 0.80),
        ("SDAI", 35.38, 22.66, 34.98, 25.17, 35.86, 19.68),
        ("PGA", 62.00, 19.28, 62.00, 19.81, 62.00, 19.17),
        ("PtGA", 66.51, 20.99, 63.95, 24.35, 69.82, 15.73),
        ("VAS", 67.77, 26.47, 66.86, 29.46, 68.94, 22.86),
        ("ESR", 32.79, 18.78, 35.55, 19.13, 29.24, 18.26),
        ("CRP", 11.84, 9.67, 12.66, 10.14, 10.78, 9.23),
        ("C peptide", 2.66, 1.34, 2.92, 1.42, 2.32, 1.19),
        ("HbA1c", 7.77, 0.70, 7.73, 0.67, 7.83, 0.76),
        ("FPG", 139.13, 42.17, 139.05, 50.09, 139.25, 29.55),
        ("Microalbuminuria", 10.88, 9.33, 12.14, 11.93, 8.15, 5.98),
        ("BMI", 27.93, 4.04, 27.59, 4.49, 28.37, 3.47),
        ("Total cholesterol", 190.52, 69.32, 182.56, 65.12, 195.52, 59.35),
        ("Triglycerides", 122.85, 54.59, 123.78, 45.12, 126.52, 49.09),
    ]
    rng = np.random.default_rng(42)
    mc_ps = []
    for nm, m0, s0, m1, s1, m2, s2 in t1_cont:
        if nm == "Microalbuminuria":
            m1, s1, m2, s2 = 11.93, 12.14, 5.98, 8.15
        u1 = rng.uniform(-0.005, 0.005, 10000)
        u2 = rng.uniform(-0.005, 0.005, 10000)
        sp = np.sqrt((21 * s1 ** 2 + 16 * s2 ** 2) / 37.0)
        t_vals = np.abs((m1 + u1) - (m2 + u2)) / (sp * math.sqrt(1 / 22 + 1 / 17))
        mc_ps.append(float(np.mean(2.0 * (1.0 - stats.t.cdf(t_vals, 37)))))
    z_mc = sum(stats.norm.ppf(1.0 - p) for p in mc_ps) / math.sqrt(len(mc_ps))
    z_no_pga = sum(stats.norm.ppf(1.0 - p) for (nm, *_), p in zip(t1_cont, mc_ps) if nm != "PGA") / math.sqrt(14)

    s1_base_cols = [
        "Age, years", "RA duration, years", "T2D duration, years", "C Peptide mg/dL",
        "A1C%_T0", "FPG mg/dL_T0", "Albuminuria mg/L_T0", "BMI_T0",
        "DAS28_T0", "SDAI_T0", "PGA_T0", "VAS PAIN_T0",
    ]
    mat = np.array([[np.nan if r[c] is None else float(r[c]) for c in s1_base_cols] for r in rows])
    arm0 = np.array([1 if r["Study Drug"] == "Anakinra" else 0 for r in rows])

    def stouffer_vec(av):
        zs = []
        for j in range(mat.shape[1]):
            x = mat[:, j]
            _, p = stats.ttest_ind(x[(av == 1) & ~np.isnan(x)], x[(av == 0) & ~np.isnan(x)], equal_var=True)
            zs.append(stats.norm.ppf(1.0 - min(max(p, 1e-6), 0.999)))
        return sum(zs) / math.sqrt(len(zs))

    obs_z = stouffer_vec(arm0)
    perm_zs = np.array([stouffer_vec(rng.permutation(arm0)) for _ in range(5000)])
    perm_p_2s = float(np.mean(np.abs(perm_zs) >= abs(obs_z)))
    print(f"  True arms (22 vs 17) rounding-aware Stouffer (15 vars): Z={z_mc:.3f} (no PGA tie: Z={z_no_pga:.3f})")
    print(f"  S1 Data exact permutation test (12 vars, 5000 shuffles): obs Z={obs_z:.3f}, two-sided p={perm_p_2s:.4f}")
    assert abs(z_no_pga) < 2.0 and perm_p_2s > 0.05

    print("\n=== 2. V14 TRIGGER 2: TABLE 4 (DAS28) IMPOSSIBLE CI & P-VALUE ===")
    beta_pub, se_pub, p_pub, ci_lo_pub, ci_hi_pub = -0.61, 0.32, 0.0482, -1.24, -0.97
    assert not (ci_lo_pub <= beta_pub <= ci_hi_pub)
    z_max_round = 0.615 / 0.315
    p_min_round = 2.0 * (1.0 - stats.norm.cdf(z_max_round))
    assert p_min_round > 0.05 and p_pub < p_min_round
    print(f"  Published Table 4 Row 1: beta={beta_pub}, SE={se_pub}, p={p_pub}, 95% CI=[{ci_lo_pub}, {ci_hi_pub}]")
    print(f"  Out-of-bounds CI: beta={beta_pub} > upper bound {ci_hi_pub} (true Wald CI: [{beta_pub - 1.96*se_pub:.2f}, {beta_pub + 1.96*se_pub:.2f}])")
    print(f"  Impossible p-value: max |z| under 2-dp rounding = {z_max_round:.4f} -> min possible p = {p_min_round:.5f} > 0.05")

    long_das = []
    for r in rows:
        a = 1.0 if r["Study Drug"] == "Anakinra" else 0.0
        for tn, cn in [(0, "DAS28_T0"), (1, "DAS28_T3"), (2, "DAS28_T6")]:
            if r[cn] is not None:
                long_das.append((r["id"], a, float(tn), float(r[cn])))
    ids_d = np.array([x[0] for x in long_das])
    arm_d = np.array([x[1] for x in long_das])
    t_d = np.array([x[2] for x in long_das])
    y_d = np.array([x[3] for x in long_das])
    t1_d, t2_d = (t_d == 1).astype(float), (t_d == 2).astype(float)

    b, se, z, p, lo, hi = fit_lmm_ml(ids_d, t_d, np.column_stack([np.ones(len(y_d)), arm_d]), y_d, random_slope=False)
    print(f"  S1 Data DAS28 Overall (RI-only ML): beta={b[1]:.3f}, SE={se[1]:.3f}, z={z[1]:.3f}, p={p[1]:.5f}, CI=[{lo[1]:.2f}, {hi[1]:.2f}]")
    assert abs(b[1] - (-0.611)) < 0.005 and abs(se[1] - 0.323) < 0.005 and p[1] > 0.05

    b_rs, se_rs, z_rs, p_rs, lo_rs, hi_rs = fit_lmm_ml(ids_d, t_d, np.column_stack([np.ones(len(y_d)), arm_d]), y_d, random_slope=True)
    print(f"  S1 Data DAS28 Overall (RI+RS ML)  : beta={b_rs[1]:.3f}, SE={se_rs[1]:.3f}, z={z_rs[1]:.3f}, p={p_rs[1]:.5f}, CI=[{lo_rs[1]:.2f}, {hi_rs[1]:.2f}]")
    assert p_rs[1] > 0.05

    X_did = np.column_stack([np.ones(len(y_d)), arm_d, t1_d, t2_d, arm_d * t1_d, arm_d * t2_d])
    bd, sed, zd, pd_, lod, hid = fit_lmm_ml(ids_d, t_d, X_did, y_d, random_slope=True)
    print(f"  S1 Data DAS28 DiD (RI+RS ML) T3   : beta={bd[4]:.3f}, SE={sed[4]:.3f}, p={pd_[4]:.4f}, CI=[{lod[4]:.2f}, {hid[4]:.2f}]")
    print(f"  S1 Data DAS28 DiD (RI+RS ML) T6   : beta={bd[5]:.3f}, SE={sed[5]:.3f}, p={pd_[5]:.4f}, CI=[{lod[5]:.2f}, {hid[5]:.2f}]")
    assert pd_[5] > 0.05

    print("\n=== 3. GOOD EULAR RESPONSE MISCLASSIFICATION (S7 TABLE & RESULTS) ===")
    coded_good_mis = []
    for r in rows:
        c6 = eular_category(r["DAS28_T0"], r["DAS28_T6"])
        if r["GOOD EULAR RESPONSE =1"] == 1.0 and c6 != "Good":
            coded_good_mis.append((r["id"], r["Study Drug"], r["DAS28_T0"], r["DAS28_T3"], r["DAS28_T6"], c6))
    print(f"  Patients coded GOOD EULAR RESPONSE = 1 failing T6 Good criteria: {len(coded_good_mis)}")
    for item in coded_good_mis:
        print(f"    ID={item[0]:2d} ({item[1]:8s}): T0={item[2]}, T3={item[3]}, T6={item[4]} -> T6 cat={item[5]}")
    assert len(coded_good_mis) == 12
    assert any(x[0] == 16 and x[3] is None and x[4] is None for x in coded_good_mis)

    a_good_t6 = [eular_category(r["DAS28_T0"], r["DAS28_T6"]) == "Good" for r in ana if r["DAS28_T6"] is not None]
    t_good_t6 = [eular_category(r["DAS28_T0"], r["DAS28_T6"]) == "Good" for r in tnf if r["DAS28_T6"] is not None]
    _, p_good_comp = stats.fisher_exact([[sum(a_good_t6), sum(t_good_t6)], [len(a_good_t6) - sum(a_good_t6), len(t_good_t6) - sum(t_good_t6)]])
    _, p_good_itt = stats.fisher_exact([[sum(a_good_t6), sum(t_good_t6)], [22 - sum(a_good_t6), 17 - sum(t_good_t6)]])
    print(f"  True Good EULAR at T6 (completers): Ana {sum(a_good_t6)}/{len(a_good_t6)} ({100*sum(a_good_t6)/len(a_good_t6):.1f}%) vs TNFi {sum(t_good_t6)}/{len(t_good_t6)} ({100*sum(t_good_t6)/len(t_good_t6):.1f}%), Fisher p={p_good_comp:.4f}")
    print(f"  True Good EULAR at T6 (strict ITT): Ana {sum(a_good_t6)}/22 ({100*sum(a_good_t6)/22:.1f}%) vs TNFi {sum(t_good_t6)}/17 ({100*sum(t_good_t6)/17:.1f}%), Fisher p={p_good_itt:.4f}")
    assert p_good_comp > 0.05 and p_good_itt > 0.05

    print("\n=== 4. TABLE 1 BASELINE DISCREPANCIES & IMBALANCES ===")
    ccs_a = sum(int(r["CCSs =1"]) for r in ana)
    ccs_t = sum(int(r["CCSs =1"]) for r in tnf)
    _, p_ccs_f = stats.fisher_exact([[ccs_a, ccs_t], [22 - ccs_a, 17 - ccs_t]])
    acpa_a = sum(int(r["ACPA =1"]) for r in ana)
    acpa_t = sum(int(r["ACPA =1"]) for r in tnf)
    ins_a = sum(int(r["Insulin therapy =1"]) for r in ana)
    ins_t = sum(int(r["Insulin therapy =1"]) for r in tnf)
    _, p_t2d_mw = stats.mannwhitneyu([r["T2D duration, years"] for r in ana], [r["T2D duration, years"] for r in tnf], alternative="two-sided")
    alb_all = [r["Albuminuria mg/L_T0"] for r in rows]
    alb_a = [r["Albuminuria mg/L_T0"] for r in ana]
    alb_t = [r["Albuminuria mg/L_T0"] for r in tnf]
    print(f"  CCSs S1 Data : Ana {ccs_a}/22 ({100*ccs_a/22:.1f}%) vs TNFi {ccs_t}/17 ({100*ccs_t/17:.1f}%), Fisher p={p_ccs_f:.4f} (Table 1 prints 13 [59.1%] vs 13 [76.5%])")
    print(f"  Insulin S1   : Ana {ins_a}/22 ({100*ins_a/22:.1f}%) vs TNFi {ins_t}/17 ({100*ins_t/17:.1f}%) (Table 1 swaps to 6 [27.3%] vs 4 [23.5%])")
    print(f"  ACPA S1 Data : Ana {acpa_a}/22 ({100*acpa_a/22:.1f}%) vs TNFi {acpa_t}/17 ({100*acpa_t/17:.1f}%) (Table 1 prints complements 14 [63.6%] vs 10 [58.8%])")
    print(f"  T2D duration : Ana med={np.median([r['T2D duration, years'] for r in ana]):.2f} vs TNFi med={np.median([r['T2D duration, years'] for r in tnf]):.2f}, MW p={p_t2d_mw:.4f}")
    print(f"  Albuminuria  : All {np.mean(alb_all):.2f}±{np.std(alb_all,ddof=1):.2f}, Ana {np.mean(alb_a):.2f}±{np.std(alb_a,ddof=1):.2f}, TNFi {np.mean(alb_t):.2f}±{np.std(alb_t,ddof=1):.2f} (Table 1 swaps Mean & SD in all 3 cols)")
    print("  Triglycerides: Table 1 All=122.85 < min(Ana=123.78, TNFi=126.52) -> mathematically impossible pooled mean")
    print(f"  RF TNFi %    : 10/17 = {100*10/17:.1f}% (Table 1 prints 45.4% = 10/22)")
    assert ccs_a == 9 and ccs_t == 13 and p_ccs_f < 0.05
    assert ins_a == 4 and ins_t == 6
    assert acpa_a == 8 and acpa_t == 7
    assert p_t2d_mw < 0.05
    assert 122.85 < min(123.78, 126.52)

    print("\n=== 5. TABLE 2 (HbA1c%) EXACT REPRODUCTION & SENSITIVITY ===")
    long_a1c = []
    for r in rows:
        a = 1.0 if r["Study Drug"] == "Anakinra" else 0.0
        for tn, cn, bn in [(0, "A1C%_T0", "BMI_T0"), (1, "A1C%_T3", "BMI_T3"), (2, "A1C%_T6", "BMI_T6")]:
            if r[cn] is not None and r[bn] is not None:
                long_a1c.append({
                    "id": r["id"], "arm": a, "t": float(tn), "y": float(r[cn]),
                    "fem": float(r["Female=1"]), "age": float(r["Age, years"]),
                    "ra": float(r["RA duration, years"]), "acpa": float(r["ACPA =1"]),
                    "ccs": float(r["CCSs =1"]), "t2d": float(r["T2D duration, years"]),
                    "oad": float(r["Oral antidiabetic drugs =1"]), "bmi": float(r[bn]),
                })
    ids_a = np.array([d["id"] for d in long_a1c])
    arm_a = np.array([d["arm"] for d in long_a1c])
    t_a = np.array([d["t"] for d in long_a1c])
    y_a = np.array([d["y"] for d in long_a1c])
    t1_a, t2_a = (t_a == 1).astype(float), (t_a == 2).astype(float)

    b_ov_ri, se_ov_ri, _, p_ov_ri, lo_ov_ri, hi_ov_ri = fit_lmm_ml(ids_a, t_a, np.column_stack([np.ones(len(y_a)), arm_a]), y_a, random_slope=False)
    b_ov_rs, se_ov_rs, _, p_ov_rs, lo_ov_rs, hi_ov_rs = fit_lmm_ml(ids_a, t_a, np.column_stack([np.ones(len(y_a)), arm_a]), y_a, random_slope=True)
    print(f"  HbA1c Overall RI-only (Table 2 Row 1): beta={b_ov_ri[1]:.2f}, SE={se_ov_ri[1]:.2f}, p={p_ov_ri[1]:.4f}, CI=[{lo_ov_ri[1]:.2f}, {hi_ov_ri[1]:.2f}]")
    print(f"  HbA1c Overall RI+RS   (stated spec)  : beta={b_ov_rs[1]:.2f}, SE={se_ov_rs[1]:.2f}, p={p_ov_rs[1]:.4f}, CI=[{lo_ov_rs[1]:.2f}, {hi_ov_rs[1]:.2f}]")
    assert abs(b_ov_ri[1] - (-0.51)) < 0.01 and p_ov_rs[1] > 0.05

    X_adj = np.column_stack([
        np.ones(len(y_a)), (1 - arm_a) * t1_a, (1 - arm_a) * t2_a, arm_a * (1 - t1_a - t2_a), arm_a * t1_a, arm_a * t2_a,
        [d["fem"] for d in long_a1c], [d["age"] for d in long_a1c], [d["ra"] for d in long_a1c],
        [d["acpa"] for d in long_a1c], [d["ccs"] for d in long_a1c], [d["t2d"] for d in long_a1c],
        [d["oad"] for d in long_a1c], [d["bmi"] for d in long_a1c],
    ])
    ba, sea, _, pa, loa, hia = fit_lmm_ml(ids_a, t_a, X_adj, y_a, random_slope=True)
    print(f"  HbA1c Adjusted Ana 6m (vs TNFi T0)   : beta={ba[5]:.2f}, SE={sea[5]:.2f}, p={pa[5]:.6f}, CI=[{loa[5]:.2f}, {hia[5]:.2f}]")
    print(f"  HbA1c Adjusted Female=1 (label Male) : beta={ba[6]:.2f}, SE={sea[6]:.2f}, p={pa[6]:.4f}, CI=[{loa[6]:.2f}, {hia[6]:.2f}]")
    print(f"  HbA1c Adjusted RA dur (pub p=0.06!)  : beta={ba[8]:.2f}, SE={sea[8]:.2f}, p={pa[8]:.4f}, CI=[{loa[8]:.2f}, {hia[8]:.2f}]")
    print(f"  HbA1c Adjusted CCSs (proves S1 Data) : beta={ba[10]:.2f}, SE={sea[10]:.2f}, p={pa[10]:.4f}, CI=[{loa[10]:.2f}, {hia[10]:.2f}]")
    assert abs(ba[5] - (-1.24)) < 0.01 and abs(ba[6] - 0.07) < 0.01 and abs(ba[10] - (-0.29)) < 0.01 and pa[8] < 0.02

    X_did_a = np.column_stack([np.ones(len(y_a)), arm_a, t1_a, t2_a, arm_a * t1_a, arm_a * t2_a])
    bda, seda, _, pda, loda, hida = fit_lmm_ml(ids_a, t_a, X_did_a, y_a, random_slope=True)
    print(f"  HbA1c Proper DiD Interaction T3      : beta={bda[4]:.2f}, SE={seda[4]:.2f}, p={pda[4]:.6f}, CI=[{loda[4]:.2f}, {hida[4]:.2f}]")
    print(f"  HbA1c Proper DiD Interaction T6      : beta={bda[5]:.2f}, SE={seda[5]:.2f}, p={pda[5]:.6f}, CI=[{loda[5]:.2f}, {hida[5]:.2f}]")
    assert pda[4] < 0.001 and pda[5] < 0.0001

    a_bocf = np.array([(r["A1C%_T6"] if r["A1C%_T6"] is not None else r["A1C%_T0"]) - r["A1C%_T0"] for r in ana])
    t_bocf = np.array([(r["A1C%_T6"] if r["A1C%_T6"] is not None else r["A1C%_T0"]) - r["A1C%_T0"] for r in tnf])
    t_b, p_b = stats.ttest_ind(a_bocf, t_bocf, equal_var=True)
    print(f"  HbA1c Strict ITT BOCF T6-T0 change   : diff={a_bocf.mean() - t_bocf.mean():.3f}, t={t_b:.3f}, p={p_b:.6f}")
    assert p_b < 0.001

    print("\n=== 6. O'BRIEN-FLEMING EARLY STOPPING BOUNDARY AUDIT ===")
    z_a2 = stats.norm.ppf(0.975)
    t_info = 39.0 / 200.0
    alpha_obf = 2.0 * (1.0 - stats.norm.cdf(z_a2 / math.sqrt(t_info)))
    z_obf = stats.norm.ppf(1.0 - alpha_obf / 2.0)
    a_t6 = [r["A1C%_T6"] for r in ana if r["A1C%_T6"] is not None]
    t_t6 = [r["A1C%_T6"] for r in tnf if r["A1C%_T6"] is not None]
    t_stop, p_stop = stats.ttest_ind(a_t6, t_t6, equal_var=True)
    print(f"  Information fraction 39/200={t_info:.3f}: Lan-DeMets OBF Z_crit={z_obf:.3f} (alpha*={alpha_obf:.7f})")
    print(f"  Paper's stated stopping stat: |t|={abs(t_stop):.3f} (p={p_stop:.5f}) < Z_crit={z_obf:.3f} (paper used 50% look Z=2.782)")
    assert abs(t_stop) < z_obf

    print("\n=== 7. SECONDARY TABLE & ELIGIBILITY CHECKS ===")
    sdai_t3_a = [r["SDAI_T3"] for r in ana if r["SDAI_T3"] is not None]
    sdai_t3_t = [r["SDAI_T3"] for r in tnf if r["SDAI_T3"] is not None]
    vas_t6_a = [r["VAS PAIN_T6"] for r in ana if r["VAS PAIN_T6"] is not None]
    vas_t6_t = [r["VAS PAIN_T6"] for r in tnf if r["VAS PAIN_T6"] is not None]
    print(f"  SDAI T3 S1 Data  : Ana {np.mean(sdai_t3_a):.2f}±{np.std(sdai_t3_a,ddof=1):.2f} vs TNFi {np.mean(sdai_t3_t):.2f}±{np.std(sdai_t3_t,ddof=1):.2f} (S8/Fig3B swap arms!)")
    print(f"  VAS T6 S1 Data   : Ana {np.mean(vas_t6_a):.2f}±{np.std(vas_t6_a,ddof=1):.2f} vs TNFi {np.mean(vas_t6_t):.2f}±{np.std(vas_t6_t,ddof=1):.2f} (S10/Fig3D print 27.47±21.67 vs 26.46±28.38)")
    print(f"  ID 16 baseline   : A1C%_T0={rows[15]['A1C%_T0']} (inclusion criterion requires >7.0%)")
    assert rows[15]["A1C%_T0"] == 7.0

    print("\nALL CHECKS PASSED.")


if __name__ == "__main__":
    main()
