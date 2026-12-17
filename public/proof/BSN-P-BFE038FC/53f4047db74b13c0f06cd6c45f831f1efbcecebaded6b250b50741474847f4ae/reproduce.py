import io
import itertools
import math
from pathlib import Path
import numpy as np
from PIL import Image
import pymupdf
from scipy import stats


def rounding_eps(val_str: str) -> float:
    if "." in val_str:
        dp = len(val_str.split(".")[1])
        return 0.5 * (10 ** -dp)
    return 0.5


def pool_from_sem(ns, means, sems):
    total_n = sum(ns)
    gm = sum(n * m for n, m in zip(ns, means)) / total_n
    sds = [s * math.sqrt(n) for s, n in zip(sems, ns)]
    ssw = sum((n - 1) * (sd ** 2) for n, sd in zip(ns, sds))
    ssb = sum(n * ((m - gm) ** 2) for n, m in zip(ns, means))
    pooled_sd = math.sqrt((ssw + ssb) / (total_n - 1))
    pooled_sem = pooled_sd / math.sqrt(total_n)
    return gm, pooled_sd, pooled_sem, sds


def anova_from_sem(ns, means, sems):
    k = len(ns)
    total_n = sum(ns)
    gm, pooled_sd, pooled_sem, sds = pool_from_sem(ns, means, sems)
    ssb = sum(n * ((m - gm) ** 2) for n, m in zip(ns, means))
    ssw = sum((n - 1) * (sd ** 2) for n, sd in zip(ns, sds))
    dfb = k - 1
    dfw = total_n - k
    msw = ssw / dfw
    f_stat = (ssb / dfb) / msw
    p_val = float(stats.f.sf(f_stat, dfb, dfw))
    return f_stat, p_val, msw, dfw, gm, pooled_sem


def tukey_p(m1, n1, m2, n2, msw, dfw, k=3):
    q = abs(m1 - m2) / math.sqrt((msw / 2.0) * (1.0 / n1 + 1.0 / n2))
    return float(q), float(stats.studentized_range.sf(q, k, dfw))


def audit_table1():
    print("=== TABLE 1 AUDIT (N=1002) ===")
    n_m = [123, 138, 134]
    n_f = [212, 196, 199]
    n_arm = [335, 334, 333]
    assert sum(n_m) == 395
    assert sum(n_f) == 607
    assert [m + f for m, f in zip(n_m, n_f)] == n_arm
    assert sum(n_arm) == 1002

    rows = [
        ("Age", [("43.8", "1.5"), ("45.3", "1.2"), ("45.5", "1.4")], [("47.4", "1.1"), ("47.2", "1.1"), ("45.2", "1.1")], "46.0", "0.5"),
        ("Weight", [("84.8", "1.4"), ("85.7", "1.2"), ("88.1", "1.5")], [("71.2", "1.1"), ("71.6", "1.2"), ("71.4", "1.3")], "77.2", "0.6"),
        ("Height", [("1.77", "0.06"), ("1.78", "0.04"), ("1.77", "0.06")], [("1.64", "0.05"), ("1.65", "0.05"), ("1.64", "0.04")], "1.70", "0.03"),
        ("BMI", [("27.0", "0.4"), ("26.9", "0.4"), ("28.1", "0.4")], [("26.4", "0.4"), ("26.2", "0.4"), ("26.4", "0.5")], "26.7", "0.2"),
    ]
    ns = n_m + n_f
    for name, m_cells, f_cells, all_m_str, all_s_str in rows:
        cells = m_cells + f_cells
        ms = [float(x[0]) for x in cells]
        sems = [float(x[1]) for x in cells]
        gm, _, psem, sds = pool_from_sem(ns, ms, sems)
        m_lo = sum(n * (float(x[0]) - rounding_eps(x[0])) for n, x in zip(ns, cells)) / sum(ns)
        m_hi = sum(n * (float(x[0]) + rounding_eps(x[0])) for n, x in zip(ns, cells)) / sum(ns)
        rep_m = float(all_m_str)
        rep_lo = rep_m - rounding_eps(all_m_str)
        rep_hi = rep_m + rounding_eps(all_m_str)
        mean_consistent = (m_lo <= rep_hi) and (m_hi >= rep_lo)
        assert mean_consistent, f"Table 1 {name} pooled mean failed"
        print(f"  {name:6s}: pooled={gm:.4f} (interval [{m_lo:.4f}, {m_hi:.4f}]) vs All={all_m_str}±{all_s_str} | pooled_SEM={psem:.5f}")
        if name == "Height":
            popoviciu_max_sd = (2.02 - 1.39) / 2.0
            assert all(sd > popoviciu_max_sd for sd in sds)
            sems_div10 = [s / 10.0 for s in sems]
            _, _, psem10, sds10 = pool_from_sem(ns, ms, sems_div10)
            assert abs(psem10 * 10.0 - float(all_s_str)) < 0.005
            print(f"    Height SEM 10x shift check: implied SDs={[round(x, 3) for x in sds]} > Popoviciu max {popoviciu_max_sd:.3f} m")
            print(f"    Height SEM / 10: implied SDs={[round(x, 4) for x in sds10]} m, pooled SEM={psem10:.5f} m (x10={psem10*10:.4f} vs 0.03)")

    ed_gm, _, ed_sem, _ = pool_from_sem(n_arm, [15.5, 15.5, 15.8], [0.2, 0.2, 0.2])
    assert abs(ed_gm - 15.6) < 0.05
    print(f"  Educ  : pooled={ed_gm:.4f}±{ed_sem:.4f} vs All=15.6±0.1")

    for label, pcts, rep_all in [("single", [34, 32, 33], 33), ("married", [53, 60, 55], 56), ("other", [13, 8, 12], 11)]:
        pooled = sum(n * p for n, p in zip(n_arm, pcts)) / sum(n_arm)
        assert abs(pooled - rep_all) < 0.5
        print(f"  Marital {label:7s}: pooled={pooled:.2f}% vs All={rep_all}%")

    p_chronic = float(stats.chi2.sf(0.087, 2))
    assert abs(p_chronic - 0.958) < 0.002
    print(f"  Chronic disease chi2=0.087 (df=2): calc_p={p_chronic:.4f} vs reported 0.958")


def audit_table2():
    print("\n=== TABLE 2 AUDIT (N=947) ===")
    t2 = [
        ("All", [317, 315, 315], [
            ("days", ["8.4", "8.5", "8.5"], ["0.5", "0.5", "0.5"], 0.982),
            ("sev", ["19.3", "18.3", "19.8"], ["1.3", "1.2", "1.3"], 0.670),
            ("symp", ["108", "108", "111"], ["8.0", "8.3", "8.0"], 0.946),
        ]),
        ("Males", [117, 137, 131], [
            ("days", ["7.1", "7.0", "7.7"], ["0.9", "8.1", "0.8"], 0.794),
            ("sev", ["17.2", "14.8", "17.1"], ["2.1", "1.6", "1.7"], 0.537),
            ("symp", ["92.0", "77.5", "98.8"], ["11.5", "10.2", "12.0"], 0.375),
        ]),
        ("Females", [200, 178, 184], [
            ("days", ["9.2", "9.5", "9.2"], ["0.7", "0.8", "0.7"], 0.930),
            ("sev", ["20.6", "20.8", "21.8"], ["1.6", "1.7", "1.8"], 0.873),
            ("symp", ["118", "129", "120"], ["10.7", "12.0", "10.7"], 0.753),
        ]),
        ("Age<40", [107, 103, 115], [
            ("days", ["8.6", "10.3", "11.1"], ["0.9", "1.0", "0.9"], 0.129),
            ("sev", ["20.6", "21.2", "26.2"], ["2.2", "2.0", "2.2"], 0.124),
            ("symp", ["123", "112", "147"], ["13.2", "12.2", "14.0"], 0.165),
        ]),
        ("Age40-59", [133, 130, 140], [
            ("days", ["9.0", "9.1", "7.7"], ["0.9", "0.8", "0.7"], 0.398),
            ("sev", ["21.1", "21.1", "18.4"], ["2.1", "2.1", "1.8"], 0.544),
            ("symp", ["113", "129", "105"], ["13.4", "14.6", "11.8"], 0.427),
        ]),
        ("Age60-85", [77, 82, 60], [
            ("days", ["7.2", "5.2", "5.5"], ["1.1", "0.9", "1.1"], 0.303),
            ("sev", ["14.5", "10.2", "10.9"], ["2.2", "1.9", "2.5"], 0.299),
            ("symp", ["78.5", "67.7", "57.4"], ["14.4", "14.8", "14.2"], 0.617),
        ]),
        ("BMI<25", [143, 149, 137], [
            ("days", ["8.6", "8.7", "9.6"], ["0.8", "0.8", "0.8"], 0.617),
            ("sev", ["20.2", "18.2", "20.3"], ["1.9", "1.7", "1.8"], 0.639),
            ("symp", ["114", "106", "109"], ["11.7", "10.8", "11.4"], 0.873),
        ]),
        ("BMI25-29.9", [90, 89, 104], [
            ("days", ["8.5", "8.3", "7.3"], ["1.1", "1.1", "0.8"], 0.615),
            ("sev", ["20.7", "17.7", "18.2"], ["2.7", "2.3", "2.1"], 0.636),
            ("symp", ["113", "95.2", "108"], ["16.9", "14.8", "14.1"], 0.713),
        ]),
        ("BMI>=30", [84, 77, 74], [
            ("days", ["8.0", "8.3", "8.5"], ["0.9", "1.0", "1.1"], 0.939),
            ("sev", ["16.3", "19.1", "21.3"], ["1.9", "2.7", "3.0"], 0.391),
            ("symp", ["93.8", "126", "118"], ["13.8", "20.4", "18.1"], 0.381),
        ]),
    ]

    anomalies = []
    for grp, ns, rows in t2:
        for var, m_strs, s_strs, rep_p in rows:
            ms = [float(x) for x in m_strs]
            sems = [float(x) for x in s_strs]
            f_stat, p_val, _, _, _, _ = anova_from_sem(ns, ms, sems)
            diff = p_val - rep_p
            if abs(diff) > 0.05:
                anomalies.append((grp, var, f_stat, p_val, rep_p))
            print(f"  {grp:10s} {var:4s}: F={f_stat:.4f}, calc_p={p_val:.4f} vs rep_p={rep_p:.3f} (diff={diff:+.4f})")

    assert len(anomalies) == 1 and anomalies[0][0] == "Males" and anomalies[0][1] == "days"
    bhatia_davis_max_sd = math.sqrt((84.0 - 7.0) * 7.0)
    bhatia_davis_max_sem = bhatia_davis_max_sd / math.sqrt(137)
    implied_sd_81 = 8.1 * math.sqrt(137)
    assert implied_sd_81 > 84.0
    assert 8.1 > bhatia_davis_max_sem
    _, p_if_07, _, _, _, _ = anova_from_sem([117, 137, 131], [7.1, 7.0, 7.7], [0.9, 0.7, 0.8])
    print(f"  Males Q-500 days 7.0±8.1: implied SD={implied_sd_81:.2f} > 84-day trial; Bhatia-Davis max SEM={bhatia_davis_max_sem:.3f}; if SEM=0.7 -> p={p_if_07:.4f} (rep 0.794)")

    all_map = {r[0]: r[1] for r in t2[0][2]}
    partitions = {
        "Gender": [t2[1], t2[2]],
        "Age": [t2[3], t2[4], t2[5]],
        "BMI": [t2[6], t2[7], t2[8]],
    }
    arms = ["Placebo", "Q-500", "Q-1000"]
    pool_contradictions = []
    for pname, blocks in partitions.items():
        for a_idx in range(3):
            assert sum(b[1][a_idx] for b in blocks) == t2[0][1][a_idx]
        for v_idx, var in enumerate(["days", "sev", "symp"]):
            for a_idx in range(3):
                ns = [b[1][a_idx] for b in blocks]
                m_strs = [b[2][v_idx][1][a_idx] for b in blocks]
                lo = sum(n * (float(ms) - rounding_eps(ms)) for n, ms in zip(ns, m_strs)) / sum(ns)
                hi = sum(n * (float(ms) + rounding_eps(ms)) for n, ms in zip(ns, m_strs)) / sum(ns)
                rep_s = all_map[var][a_idx]
                rep_lo = float(rep_s) - rounding_eps(rep_s)
                rep_hi = float(rep_s) + rounding_eps(rep_s)
                if not ((lo <= rep_hi) and (hi >= rep_lo)):
                    pool_contradictions.append((pname, arms[a_idx], var, lo, hi, rep_s))
                    print(f"  STRATUM POOLING CONTRADICTION: {pname} {arms[a_idx]} {var}: [{lo:.3f}, {hi:.3f}] vs All {rep_s} [{rep_lo:.2f}, {rep_hi:.2f}]")
    assert len(pool_contradictions) == 2
    assert {(x[0], x[1], x[2]) for x in pool_contradictions} == {("Gender", "Q-500", "sev"), ("Gender", "Q-500", "symp")}
    return t2


def audit_table3(t2):
    print("\n=== TABLE 3 AUDIT (N=948) ===")
    t3 = [
        ("Fitness", [143, 467, 338], [
            ("days", ["10.6", "8.5", "7.5"], ["0.8", "0.4", "0.5"], 0.0043, [False, False, True]),
            ("sev", ["25.9", "18.7", "16.4"], ["2.1", "1.0", "1.1"], 0.0001, [False, True, True]),
            ("symp", ["142", "101", "87.7"], ["12.8", "6.3", "7.1"], 0.0004, [False, True, True]),
        ]),
        ("Stress", [129, 464, 355], [
            ("days", ["9.9", "9.0", "7.2"], ["0.9", "0.5", "0.5"], 0.0036, [False, True, True]),
            ("sev", ["22.2", "21.2", "15.0"], ["2.1", "1.1", "1.0"], 0.0001, [False, True, True]),
            ("symp", ["125", "116", "76.3"], ["12.7", "6.6", "6.2"], 0.0001, [False, True, True]),
        ]),
        ("Fruit", [262, 343, 343], [
            ("days", ["10.6", "8.5", "7.5"], ["0.8", "0.4", "0.5"], 0.0220, [False, False, True]),
            ("sev", ["25.9", "18.7", "16.4"], ["2.1", "1.0", "1.1"], 0.0001, [False, False, True]),
            ("symp", ["142", "101", "87.7"], ["12.8", "6.3", "7.1"], 0.0372, [False, False, True]),
        ]),
    ]

    fit_cells = [(r[1], r[2]) for r in t3[0][2]]
    fru_cells = [(r[1], r[2]) for r in t3[2][2]]
    assert fit_cells == fru_cells
    print("  Verified: All 9 mean ± SEM cells (18 values) in Table 3 Fruit are digit-for-digit identical to Fitness.")

    grand_means = {}
    for grp, ns, rows in t3:
        assert sum(ns) == 948
        grand_means[grp] = {}
        for var, m_strs, s_strs, rep_p, stars in rows:
            ms = [float(x) for x in m_strs]
            sems = [float(x) for x in s_strs]
            f_stat, p_val, msw, dfw, gm, psem = anova_from_sem(ns, ms, sems)
            gm_lo = sum(n * (float(x) - rounding_eps(x)) for n, x in zip(ns, m_strs)) / sum(ns)
            gm_hi = sum(n * (float(x) + rounding_eps(x)) for n, x in zip(ns, m_strs)) / sum(ns)
            grand_means[grp][var] = (gm, gm_lo, gm_hi)

            m_opts = [[float(x) - rounding_eps(x), float(x) + rounding_eps(x)] for x in m_strs]
            s_opts = [[float(x) - rounding_eps(x), float(x) + rounding_eps(x)] for x in s_strs]
            p_min, p_max = 1.0, 0.0
            for m_c in itertools.product(*m_opts):
                for s_c in itertools.product(*s_opts):
                    _, pc, _, _, _, _ = anova_from_sem(ns, list(m_c), list(s_c))
                    p_min = min(p_min, pc)
                    p_max = max(p_max, pc)

            _, p12 = tukey_p(ms[0], ns[0], ms[1], ns[1], msw, dfw)
            _, p13 = tukey_p(ms[0], ns[0], ms[2], ns[2], msw, dfw)
            _, p23 = tukey_p(ms[1], ns[1], ms[2], ns[2], msw, dfw)
            print(f"  {grp:7s} {var:4s}: gm={gm:.3f} [{gm_lo:.3f},{gm_hi:.3f}] | F={f_stat:.3f}, calc_p={p_val:.6f} [{p_min:.6f},{p_max:.6f}] vs rep={rep_p:.4f} | Tukey 1v2={p12:.4f}(*{stars[1]}) 1v3={p13:.4f}(*{stars[2]}) 2v3={p23:.4f}")

            if grp == "Fruit":
                assert p_max < rep_p - 0.00005, f"Fruit {var} expected ANOVA contradiction"
                assert p12 < 0.05 and not stars[1], f"Fruit {var} expected Tukey 1v2 contradiction"
            if grp == "Stress":
                assert p12 > 0.60 and stars[1], f"Stress {var} expected Medium-vs-High asterisk contradiction"
                assert p13 < 0.05 and p23 < 0.05

    t2_ns = t2[0][1]
    t2_symp_strs = t2[0][2][2][1]
    t2_symp_lo = sum(n * (float(x) - rounding_eps(x)) for n, x in zip(t2_ns, t2_symp_strs))
    t2_symp_mid = sum(n * float(x) for n, x in zip(t2_ns, t2_symp_strs))
    t3_fit_symp_hi = 948 * grand_means["Fitness"]["symp"][2]
    t3_str_symp_hi = 948 * grand_means["Stress"]["symp"][2]
    assert t2_symp_lo > t3_fit_symp_hi
    assert t2_symp_lo > t3_str_symp_hi
    print(f"  Table 2 (N=947) vs Table 3 (N=948) URTI symptom total sum:")
    print(f"    Table 2 sum={t2_symp_mid:.1f} (min {t2_symp_lo:.1f}) > Table 3 Fitness max {t3_fit_symp_hi:.1f} and Stress max {t3_str_symp_hi:.1f}")
    print(f"    Deficit despite +1 subject: {t2_symp_mid - 948 * grand_means['Fitness']['symp'][0]:.1f} symptom points")


def audit_figure2(pdf_path: Path):
    print("\n=== FIGURE 2 AUDIT (Age >= 40, Top Half Fitness; Text N=325 vs Fig N=326) ===")
    ns = [109, 114, 103]
    assert sum(ns) == 326

    doc = pymupdf.open(str(pdf_path))
    p6_imgs = doc[5].get_images()
    xref = p6_imgs[0][0]
    img_dict = doc.extract_image(xref)
    arr = np.array(Image.open(io.BytesIO(img_dict["image"])).convert("L"))
    assert arr.shape == (887, 600)

    def measure_panel(y_start, y_end, y_max_val):
        sub = arr[y_start:y_end, :]
        dark_cols = (sub < 50).sum(axis=0)
        bar_cols = np.where(dark_cols > 60)[0]
        splits = np.where(np.diff(bar_cols) > 10)[0] + 1
        groups = np.split(bar_cols, splits)
        bar_x = [(int(g[0]), int(g[-1]), int((g[0] + g[-1]) // 2)) for g in groups if len(g) > 30]
        assert len(bar_x) == 3

        grid_ys = [y for y in range(sub.shape[0]) if np.median(sub[y, 90:580]) < 220 and np.mean(sub[y, 90:580] < 220) > 0.75]
        clusters = []
        for y in grid_ys:
            if not clusters or y - clusters[-1][-1] > 3:
                clusters.append([y])
            else:
                clusters[-1].append(y)
        centers = [float(np.mean(c)) for c in clusters]
        y_top, y_bot = centers[0], centers[-1]
        px_per_unit = (y_bot - y_top) / y_max_val

        means_meas, sems_meas = [], []
        for _, _, xc in bar_x:
            col_bar = sub[:int(y_bot), xc - 15:xc + 15].mean(axis=1)
            bar_top_y = int(np.where(col_bar < 50)[0][0])
            m_val = (y_bot - bar_top_y) / px_per_unit
            err_ys = []
            for y in range(bar_top_y - 1, max(0, bar_top_y - 120), -1):
                if sub[y, xc - 3:xc + 4].min() < 150:
                    err_ys.append(y)
                elif len(err_ys) > 3:
                    break
            cap_y = min(err_ys)
            cap_profile = sub[cap_y - 2:cap_y + 3, xc - 15:xc + 15]
            cap_rows = np.where((cap_profile < 150).sum(axis=1) >= 6)[0]
            cap_exact = float(cap_y - 2 + np.mean(cap_rows)) if len(cap_rows) > 0 else float(cap_y)
            err_top_val = (y_bot - cap_exact) / px_per_unit
            means_meas.append(m_val)
            sems_meas.append(err_top_val - m_val)
        return means_meas, sems_meas, px_per_unit

    def evaluate_panel(label, y0, y1, ymax, printed_means, m_eps_list, rep_p):
        m_meas, s_meas, ppu = measure_panel(y0, y1, ymax)
        sem_eps = 1.5 / ppu
        f_stat, p_anova, msw, dfw, _, _ = anova_from_sem(ns, printed_means, s_meas)
        q13, p_tuk = tukey_p(printed_means[0], ns[0], printed_means[2], ns[2], msw, dfw)
        t_lsd = abs(printed_means[0] - printed_means[2]) / math.sqrt(msw * (1.0 / ns[0] + 1.0 / ns[2]))
        p_lsd = float(2.0 * stats.t.sf(t_lsd, dfw))
        sds = [s * math.sqrt(n) for s, n in zip(s_meas, ns)]
        sp2 = ((ns[0] - 1) * sds[0] ** 2 + (ns[2] - 1) * sds[2] ** 2) / (ns[0] + ns[2] - 2)
        t_2s = abs(printed_means[0] - printed_means[2]) / math.sqrt(sp2 * (1.0 / ns[0] + 1.0 / ns[2]))
        p_2s = float(2.0 * stats.t.sf(t_2s, ns[0] + ns[2] - 2))

        pa_rng, pt_rng, pl_rng, p2_rng = [1.0, 0.0], [1.0, 0.0], [1.0, 0.0], [1.0, 0.0]
        m_opts = [[m - e, m + e] for m, e in zip(printed_means, m_eps_list)]
        s_opts = [[s - sem_eps, s + sem_eps] for s in s_meas]
        for mc in itertools.product(*m_opts):
            for sc in itertools.product(*s_opts):
                _, pa, msw_c, dfw_c, _, _ = anova_from_sem(ns, list(mc), list(sc))
                _, pt = tukey_p(mc[0], ns[0], mc[2], ns[2], msw_c, dfw_c)
                tl = abs(mc[0] - mc[2]) / math.sqrt(msw_c * (1.0 / ns[0] + 1.0 / ns[2]))
                pl = float(2.0 * stats.t.sf(tl, dfw_c))
                sd_c = [s * math.sqrt(n) for s, n in zip(sc, ns)]
                sp2_c = ((ns[0] - 1) * sd_c[0] ** 2 + (ns[2] - 1) * sd_c[2] ** 2) / (ns[0] + ns[2] - 2)
                t2c = abs(mc[0] - mc[2]) / math.sqrt(sp2_c * (1.0 / ns[0] + 1.0 / ns[2]))
                p2c = float(2.0 * stats.t.sf(t2c, ns[0] + ns[2] - 2))
                for rng, v in [(pa_rng, pa), (pt_rng, pt), (pl_rng, pl), (p2_rng, p2c)]:
                    rng[0] = min(rng[0], v)
                    rng[1] = max(rng[1], v)

        print(f"  {label} (reported P={rep_p}):")
        print(f"    Digitized means={[round(x, 2) for x in m_meas]} (printed {printed_means}), SEMs={[round(x, 3) for x in s_meas]} (±{sem_eps:.3f})")
        print(f"    1-way ANOVA:       F={f_stat:.4f}, p={p_anova:.4f} (box [{pa_rng[0]:.4f}, {pa_rng[1]:.4f}])")
        print(f"    Tukey HSD (P v Q): q={q13:.4f}, p={p_tuk:.4f} (box [{pt_rng[0]:.4f}, {pt_rng[1]:.4f}])")
        print(f"    Fisher LSD (P v Q): t={t_lsd:.4f}, p={p_lsd:.4f} (box [{pl_rng[0]:.4f}, {pl_rng[1]:.4f}])")
        print(f"    2-sample t (P v Q): t={t_2s:.4f}, p={p_2s:.4f} (box [{p2_rng[0]:.4f}, {p2_rng[1]:.4f}])")
        return pa_rng, pt_rng, p2_rng

    pa_a, pt_a, p2_a = evaluate_panel("Fig 2A (URTI Total Days)", 0, 440, 10.0, [8.1, 6.8, 5.6], [0.05, 0.05, 0.05], 0.048)
    pa_b, pt_b, p2_b = evaluate_panel("Fig 2B (URTI Severity)", 440, 887, 25.0, [18.0, 14.0, 11.5], [0.11, 0.11, 0.05], 0.020)

    assert pa_a[0] > 0.05 and pt_a[0] > 0.05
    assert p2_a[0] <= 0.048 <= p2_a[1]
    assert pt_b[0] > 0.020
    assert p2_b[0] <= 0.020 <= p2_b[1]


def main():
    base = Path("/Users/donncha/.t3/scratch/2026-12-16-run-a-scan-to-find-fdb11c3f/deep_audit/phrs_05001")
    audit_table1()
    t2 = audit_table2()
    audit_table3(t2)
    audit_figure2(base / "PMC7128946.1.pdf")
    print("\nALL ASSERTIONS PASSED (EXIT 0).")


if __name__ == "__main__":
    main()
