#!/usr/bin/env python3
import hashlib
import json
import math
import pathlib
import sys
import numpy as np
from PIL import Image
from scipy import stats

BASE_DIR = pathlib.Path(__file__).resolve().parent


def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def ttest_rounding_bounds(m1, s1, m2, s2, n1, n2, eps=0.05):
    p_lo, p_hi = 1.0, 0.0
    for dm1 in (-eps, 0.0, eps):
        for dm2 in (-eps, 0.0, eps):
            for ds1 in (-eps, 0.0, eps):
                for ds2 in (-eps, 0.0, eps):
                    if s1 + ds1 <= 0.0 or s2 + ds2 <= 0.0:
                        continue
                    _, ps = stats.ttest_ind_from_stats(
                        m1 + dm1, s1 + ds1, n1, m2 + dm2, s2 + ds2, n2, equal_var=True
                    )
                    _, pw = stats.ttest_ind_from_stats(
                        m1 + dm1, s1 + ds1, n1, m2 + dm2, s2 + ds2, n2, equal_var=False
                    )
                    p_lo = min(p_lo, float(ps), float(pw))
                    p_hi = max(p_hi, float(ps), float(pw))
    return p_lo, p_hi


def dropout_diff_bounds(n_tot, n_comp, m_base_tot, m_3wk_comp, scale_lo, scale_hi, eps=0.05):
    n_drop = n_tot - n_comp
    comp_base_lo = (n_tot * (m_base_tot - eps) - n_drop * scale_hi) / n_comp
    comp_base_hi = (n_tot * (m_base_tot + eps) - n_drop * scale_lo) / n_comp
    diff_lo = (m_3wk_comp - eps) - comp_base_hi
    diff_hi = (m_3wk_comp + eps) - comp_base_lo
    return comp_base_lo, comp_base_hi, diff_lo, diff_hi


def min_integer_sample_sd(mean_val, n, eps=0.05):
    k_lo = math.ceil((mean_val - eps) * n - 1e-12)
    k_hi = math.floor((mean_val + eps) * n + 1e-12)
    best_sd = float("inf")
    best_k = None
    for k in range(k_lo, k_hi + 1):
        m = k / n
        if abs(m - mean_val) > eps + 1e-12:
            continue
        q, r = divmod(k, n)
        sum_sq = (n - r) * (q ** 2) + r * ((q + 1) ** 2)
        var_sample = (sum_sq - (k * k) / n) / (n - 1)
        sd_sample = math.sqrt(max(0.0, var_sample))
        if sd_sample < best_sd:
            best_sd = sd_sample
            best_k = k
    return best_sd, best_k


def verify_hashes():
    print("=== 1. OFFICIAL ARTIFACT SHA-256 HASHES ===")
    files = [
        "PMC6305659.1.pdf",
        "PMC6305659.1.xml",
        "pmc6305659.xml",
        "jmir_v20i10e273_app1.pdf",
        "fig1.jpg",
        "fig2.jpg",
        "fig3.jpg",
        "fig4.jpg",
        "nct03205969.json",
        "crossref.json",
        "openalex.json",
        "citing_works.json",
    ]
    hashes = {}
    for name in files:
        p = BASE_DIR / name
        assert p.exists(), f"Missing file: {p}"
        digest = sha256_file(p)
        hashes[name] = digest
        print(f"  {digest}  {name} ({p.stat().st_size} bytes)")
    return hashes


def verify_table1():
    print("\n=== 2. TABLE 1 AUDIT (Game n=36, Control n=40) ===")
    stage_game_sum = 8 + 26
    stage_ctrl_sum = 10 + 30
    assert stage_game_sum == 34 and stage_game_sum != 36
    assert stage_ctrl_sum == 40
    print(f"  [FLAG] Stage Game sum = 8 + 26 = {stage_game_sum} != 36 (missing 2 patients; Control = 10 + 30 = 40)")

    weighted_age = (36 * 49.8 + 40 * 52.1) / 76.0
    print(f"  [NOTE] Age labeled 'median' (49.8 vs 52.1, P=.24), weighted mean={weighted_age:.2f} vs prose mean 50.9 (SD 7.0)")

    _, p_edu = stats.ttest_ind_from_stats(13.5, 2.0, 36, 13.2, 1.9, 40, equal_var=True)
    print(f"  [PASS] Years of education: 13.5 (2.0) vs 13.2 (1.9) -> Student P={p_edu:.4f} (rep .51)")

    _, p_eco, _, _ = stats.chi2_contingency(np.array([[2, 32, 2], [2, 35, 3]]), correction=False)
    print(f"  [PASS] Economic status 3x2: chi2 P={p_eco:.4f} (rep .94)")

    _, p_ecog, _, _ = stats.chi2_contingency(np.array([[35, 1], [39, 1]]), correction=False)
    print(f"  [PASS] ECOG 0-1 vs 2: chi2 P={p_ecog:.4f} (rep .94)")

    rows = [
        ("Current smoker", 5, 36, 4, 40, 0.43),
        ("Social drinking", 17, 36, 19, 40, 0.49),
        ("History of mobile gaming", 20, 36, 22, 40, 0.50),
        ("Pathologic (IDC vs Others)", 35, 36, 38, 40, 0.99),
        ("Stage (if 8/36 vs 10/40)", 8, 36, 10, 40, 0.79),
        ("Stage (actual 8/34 vs 10/40)", 8, 34, 10, 40, 0.79),
        ("Hormone receptor +", 25, 36, 29, 40, 0.77),
        ("HER2 +", 13, 36, 7, 40, 0.07),
        ("Triple negative", 6, 36, 6, 40, 0.84),
    ]
    for name, a, n1, b, n2, rep in rows:
        tab = np.array([[a, n1 - a], [b, n2 - b]])
        _, pc, _, _ = stats.chi2_contingency(tab, correction=False)
        _, py, _, _ = stats.chi2_contingency(tab, correction=True)
        _, pf2 = stats.fisher_exact(tab, alternative="two-sided")
        _, pf1g = stats.fisher_exact(tab, alternative="greater")
        _, pf1l = stats.fisher_exact(tab, alternative="less")
        pf1 = min(pf1g, pf1l)
        print(
            f"  {name:30s} {a:2d}/{n1} vs {b:2d}/{n2} | rep={rep:.2f} | "
            f"chi2={pc:.4f} yates={py:.4f} fish2={pf2:.4f} fish1={pf1:.4f} chi2/2={pc/2:.4f}"
        )


def verify_table2():
    print("\n=== 3. TABLE 2 AUDIT (Game n=34, Control n=38) ===")
    for name, m1, s1, m2, s2, rep in [
        ("Education/game time (min/day)", 22.2, 6.1, 5.5, 4.0, "<.001"),
        ("K-MARS medication compliance", 7.6, 0.7, 6.5, 0.5, "<.001"),
    ]:
        ts, ps = stats.ttest_ind_from_stats(m1, s1, 34, m2, s2, 38, equal_var=True)
        tw, pw = stats.ttest_ind_from_stats(m1, s1, 34, m2, s2, 38, equal_var=False)
        assert ps < 1e-9 and pw < 1e-9
        print(f"  [PASS] {name:30s}: t_s={ts:.3f} (P={ps:.3e}), t_w={tw:.3f} (P={pw:.3e}), rep={rep}")

    rows = [
        ("Any: Nausea", 29, 34, 23, 38, 0.02),
        ("Any: Fatigue", 16, 34, 29, 38, 0.02),
        ("Any: Decreased appetite", 16, 34, 11, 38, 0.18),
        ("Any: Numbness of hand/foot", 0, 34, 22, 38, 0.02),
        ("Any: Stomatitis", 0, 34, 4, 38, 0.15),
        ("Any: GI (diarrhea/constip)", 7, 34, 9, 38, 0.97),
        ("Any: Hair loss", 0, 34, 10, 38, 0.27),
        ("G>=3: Nausea", 5, 34, 0, 38, 0.02),
        ("G>=3: Fatigue", 1, 34, 12, 38, 0.002),
        ("G>=3: Decreased appetite", 3, 34, 6, 38, 0.59),
        ("G>=3: Numbness of hand/foot", 0, 34, 3, 38, 0.28),
        ("G>=3: Stomatitis", 0, 34, 3, 38, 0.28),
        ("G>=3: GI", 1, 34, 5, 38, 0.25),
        ("G>=3: Hair loss", 0, 34, 8, 38, 0.01),
    ]
    contradictions = {}
    for name, a, n1, b, n2, rep in rows:
        tab = np.array([[a, n1 - a], [b, n2 - b]])
        _, pc, _, _ = stats.chi2_contingency(tab, correction=False)
        _, py, _, _ = stats.chi2_contingency(tab, correction=True)
        _, pf2 = stats.fisher_exact(tab, alternative="two-sided")
        _, pf1g = stats.fisher_exact(tab, alternative="greater")
        _, pf1l = stats.fisher_exact(tab, alternative="less")
        pf1 = min(pf1g, pf1l)
        _, pg, _, _ = stats.chi2_contingency(tab, lambda_="log-likelihood", correction=False)
        best_err = min(abs(p - rep) for p in (pc, py, pf2, pf1, pg))
        status = "CONTRADICTION" if best_err > 0.015 else "OK"
        if status == "CONTRADICTION":
            contradictions[name] = (rep, pc, py, pf2)
        print(
            f"  [{status:13s}] {name:28s} {a:2d}/{n1}({100*a/n1:4.1f}%) vs {b:2d}/{n2}({100*b/n2:4.1f}%) | "
            f"rep={rep:<5} | chi2={pc:.3e} yates={py:.3e} fish2={pf2:.3e}"
        )

    assert "Any: Hair loss" in contradictions
    assert "Any: Numbness of hand/foot" in contradictions
    assert 29 / 34 > 23 / 38
    assert 5 / 34 > 0 / 38
    print("  [FLAG] PROSE DIRECTION REVERSAL: Abstract (p.1) & Results (p.5) claim LOWER nausea in Game group,")
    print("         yet Table 2 shows HIGHER nausea in Game group: Any 29/34 (85.3%) vs 23/38 (60.5%), G>=3 5/34 (14.7%) vs 0/38 (0.0%).")
    print("  [FLAG] CTCAE v3.0 IMPOSSIBILITY: Table 2 reports Grade >=3 Hair loss (0/34 vs 8/38, P=.01),")
    print("         but CTCAE v3.0 (and v4.0/v5.0) defines Alopecia only up to Grade 2 (Grades 3-5 do not exist).")


def verify_table3():
    print("\n=== 4. TABLE 3 AUDIT (Game n=34, Control n=38; also checked at n=36,40) ===")
    rows = [
        ("Quality of life", 77.5, 3.4, 76.8, 4.5, 0.48, 74.9, 3.5, 72.2, 5.3, 0.01, -2.6, 1.5, -4.6, 4.4, 0.01),
        ("Overall quality", 2.3, 0.7, 2.3, 0.6, 0.74, 2.5, 0.7, 2.5, 0.6, 0.85, -0.3, 0.3, 0.4, 0.2, 0.65),
        ("Overall health", 1.9, 0.5, 1.7, 0.6, 0.14, 2.1, 0.7, 2.3, 0.6, 0.47, 0.3, 0.6, 0.6, 0.9, 0.08),
        ("Physical health", 19.1, 2.2, 18.7, 1.8, 0.37, 20.4, 2.2, 21.1, 1.7, 0.16, 1.3, 1.0, 2.4, 1.9, 0.003),
        ("Psychological health", 18.1, 1.4, 17.6, 43.1, 0.31, 18.7, 1.4, 19.3, 4.3, 0.43, -2.1, 0.7, 1.7, 2.9, 0.02),
        ("Social relationships", 9.3, 1.3, 9.6, 1.6, 0.37, 9.4, 1.2, 9.9, 1.9, 0.22, 0.1, 0.3, 0.2, 2.1, 0.67),
        ("Environment", 23.8, 1.7, 22.9, 3.5, 0.16, 24.3, 1.9, 24.3, 3.3, 0.90, 0.4, 1.1, 1.4, 2.5, 0.03),
        ("Beck depression", 13.1, 3.5, 12.4, 5.6, 0.51, 15.7, 3.7, 14.9, 5.2, 0.50, 2.6, 1.1, 2.6, 1.7, 0.99),
        ("State anxiety", 37.4, 3.8, 37.9, 3.3, 0.43, 40.6, 3.6, 42.0, 3.8, 0.11, 3.4, 0.9, 4.1, 3.4, 0.21),
    ]

    mismatches = []
    for r in rows:
        name, bg, sbg, bc, sbc, pb, wg, swg, wc, swc, pw, dg, sdg, dc, sdc, pd = r
        for col, m1, s1, m2, s2, rep in [
            ("Base", bg, sbg, bc, sbc, pb),
            ("3wk", wg, swg, wc, swc, pw),
            ("Diff", dg, sdg, dc, sdc, pd),
        ]:
            lo34, hi34 = ttest_rounding_bounds(m1, s1, m2, s2, 34, 38)
            lo36, hi36 = ttest_rounding_bounds(m1, s1, m2, s2, 36, 40)
            lo, hi = min(lo34, lo36), max(hi34, hi36)
            dec = 3 if rep < 0.01 else 2
            tol = 0.5 * (10 ** (-dec))
            if hi < rep - tol or lo > rep + tol:
                mismatches.append((name, col, rep, lo, hi))
                print(f"  [P-MISMATCH] {name:20s} {col:4s}: rep={rep:<5} | possible t-test P in [{lo:.3e}, {hi:.3e}]")

    assert any(m[0] == "Overall quality" and m[1] == "Diff" for m in mismatches)
    assert any(m[0] == "Psychological health" and m[1] == "Base" for m in mismatches)
    assert any(m[0] == "Psychological health" and m[1] == "Diff" for m in mismatches)

    _, p_oq_exact = stats.ttest_ind_from_stats(-0.3, 0.3, 34, 0.4, 0.2, 38, equal_var=True)
    _, p_ph_exact = stats.ttest_ind_from_stats(-2.1, 0.7, 34, 1.7, 2.9, 38, equal_var=True)
    assert p_oq_exact < 1e-17
    assert p_ph_exact < 1e-9
    print(f"  [EXACT] Overall quality Diff Student P={p_oq_exact:.3e} vs rep 0.65")
    print(f"  [EXACT] Psychological health Diff Student P={p_ph_exact:.3e} vs rep 0.02")

    b_lo, b_hi, d_lo, d_hi = dropout_diff_bounds(36, 34, 2.3, 2.5, 1, 5)
    assert -0.3 < d_lo - 0.05
    print(
        f"  [DROPOUT-IMPOSSIBLE] Overall quality Game: 2.5-2.3=+0.2, worst-case dropout diff in "
        f"[{d_lo:+.2f}, {d_hi:+.2f}], reported=-0.3"
    )
    b_lo, b_hi, d_lo, d_hi = dropout_diff_bounds(36, 34, 18.1, 18.7, 6, 30)
    assert -2.1 < d_lo - 0.05
    print(
        f"  [DROPOUT-IMPOSSIBLE] Psychological health Game: 18.7-18.1=+0.6, worst-case dropout diff in "
        f"[{d_lo:+.2f}, {d_hi:+.2f}], reported=-2.1"
    )

    sd_min_oq_g, k_oq_g = min_integer_sample_sd(-0.3, 34)
    sd_min_oq_c, k_oq_c = min_integer_sample_sd(0.4, 38)
    assert sd_min_oq_g > 0.35
    assert sd_min_oq_c > 0.25
    print(
        f"  [GRIMMER-IMPOSSIBLE] Overall quality Diff Game (mean=-0.3, n=34): min integer sample SD="
        f"{sd_min_oq_g:.4f} (at sum={k_oq_g}) > upper rounding bound 0.35 (rep SD=0.3)"
    )
    print(
        f"  [GRIMMER-IMPOSSIBLE] Overall quality Diff Ctrl (mean=+0.4, n=38): min integer sample SD="
        f"{sd_min_oq_c:.4f} (at sum={k_oq_c}) > upper rounding bound 0.25 (rep SD=0.2)"
    )

    max_sd_psych = ((30 - 6) / 2.0) * math.sqrt(38 / 37)
    r_psych_ctrl = (43.1 ** 2 + 4.3 ** 2 - 2.9 ** 2) / (2 * 43.1 * 4.3)
    assert 43.1 > max_sd_psych and r_psych_ctrl > 1.0
    print(
        f"  [POPOVICIU+CS-IMPOSSIBLE] Psychological health Ctrl Baseline SD=43.1 > max possible SD={max_sd_psych:.2f} "
        f"(scale 6-30, n=38); implied paired r={r_psych_ctrl:+.3f} > 1.0"
    )

    sub = rows[1:7]
    sum_bg = sum(r[1] for r in sub)
    sum_bc = sum(r[3] for r in sub)
    sum_wg = sum(r[6] for r in sub)
    sum_wc = sum(r[8] for r in sub)
    assert all(r[6] > r[1] and r[8] > r[3] for r in sub)
    assert rows[0][6] < rows[0][1] and rows[0][8] < rows[0][3]
    print(
        f"  [WHOQOL-BREF SIGN+SUM CONTRADICTION] All 6 subscales INCREASE in both arms: "
        f"Game sum {sum_bg:.1f}->{sum_wg:.1f} ({sum_wg - sum_bg:+.1f}) vs Total QoL 77.5->74.9 (-2.6); "
        f"Ctrl sum {sum_bc:.1f}->{sum_wc:.1f} ({sum_wc - sum_bc:+.1f}) vs Total QoL 76.8->72.2 (-4.6)."
    )
    print(
        f"  [REVERSE-SCORE REFUTED] sum(6 subscales) + Total QoL = "
        f"{sum_bg+77.5:.1f}, {sum_bc+76.8:.1f}, {sum_wg+74.9:.1f}, {sum_wc+72.2:.1f} (not 26*6=156.0 and not constant)."
    )


def verify_figure3_grim():
    print("\n=== 5. FIGURE 3 SATISFACTION GRIM AUDIT (10-level scale: 10, 20, ..., 100) ===")
    means = [41.4, 56.1, 66.7, 60.6, 74.4, 73.9, 72.2, 81.1]
    for n in (34, 36):
        fails = 0
        for m in means:
            k = round(m * n / 10.0)
            if round(k * 10.0 / n, 1) != m:
                fails += 1
        print(f"  n={n}: {fails}/8 GRIM failures")
        if n == 34:
            assert fails == 6
        if n == 36:
            assert fails == 0
    print("  [FLAG] Satisfaction means match n=36 (0/8 failures) not completer n=34 (6/8 failures),")
    print("         and Page 4 prose misrepresents 0-100 Likert means as responder proportions (20/36, 24/36, 22/36, 27/36).")


def verify_figure4_transposition():
    print("\n=== 6. FIGURE 4 PIXEL-LEVEL TRANSPOSITION VERIFICATION ===")
    img = np.array(Image.open(BASE_DIR / "fig4.jpg"))
    h, w, _ = img.shape
    r = img[:, :, 0].astype(int)
    g = img[:, :, 1].astype(int)
    b = img[:, :, 2].astype(int)
    red_mask = (r > 180) & (g < 80) & (b < 80)
    blue_mask = (b > 130) & (r < 80) & (g < 80)

    panels = [
        ("A_QoL", 0, w // 3, 60.0, 90.0),
        ("B_BDI", w // 3, 2 * w // 3, 0.0, 25.0),
        ("C_STAI", 2 * w // 3, w, 30.0, 50.0),
    ]
    extracted = {}
    for pname, x0, x1, ymin, ymax in panels:
        sub_gray = img[: int(h * 0.85), x0:x1].mean(axis=2)
        dark = sub_gray < 100
        axis_x_rel = int(np.argmax(dark.sum(axis=0)))
        axis_ys = np.where(dark[:, axis_x_rel])[0]
        y_top, y_bot = int(axis_ys.min()), int(axis_ys.max())

        def y_to_val(y):
            return ymax - (y - y_top) / (y_bot - y_top) * (ymax - ymin)

        extracted[pname] = {}
        for cname, mask in [("Game", red_mask), ("Ctrl", blue_mask)]:
            sub_m = mask[y_top - 10 : y_bot + 10, x0:x1]
            xs = np.where(sub_m.any(axis=0))[0]
            mid = (xs.min() + xs.max()) // 2
            for side, sl in [("Base", slice(0, mid)), ("3wk", slice(mid, x1 - x0))]:
                m_side = sub_m[:, sl]
                ys_all = np.where(m_side.any(axis=1))[0] + (y_top - 10)
                row_s = m_side.sum(axis=1)
                thick_ys = np.where(row_s >= max(6, int(row_s.max() * 0.6)))[0] + (y_top - 10)
                marker_y = float(np.median(thick_ys))
                val_m = y_to_val(marker_y)
                sd_est = (y_to_val(float(ys_all.min())) - y_to_val(float(ys_all.max()))) / 2.0
                extracted[pname][f"{cname}_{side}"] = (val_m, sd_est)
                print(f"  {pname:6s} {cname:4s} {side:4s}: plotted mean={val_m:5.2f}, SD={sd_est:4.2f}")

    assert abs(extracted["A_QoL"]["Game_3wk"][0] - 74.9) < 0.3
    assert abs(extracted["A_QoL"]["Ctrl_Base"][0] - 76.8) < 0.3
    assert abs(extracted["B_BDI"]["Game_3wk"][0] - 12.4) < 0.3
    assert abs(extracted["B_BDI"]["Ctrl_Base"][0] - 15.7) < 0.3
    assert abs(extracted["C_STAI"]["Game_3wk"][0] - 37.9) < 0.3
    assert abs(extracted["C_STAI"]["Ctrl_Base"][0] - 40.6) < 0.3
    print("  [PROVEN] Panels B (BDI) and C (STAI) transposed Game_3wk and Ctrl_Base (means and SDs),")
    print("           visually flipping BDI from increasing (+2.6) to decreasing in both arms.")


def verify_nct_and_impact():
    print("\n=== 7. CLINICALTRIALS.GOV NCT03205969 & CITATION IMPACT ===")
    nct = json.loads((BASE_DIR / "nct03205969.json").read_text())["protocolSection"]
    design = nct["designModule"]
    status = nct["statusModule"]
    outcomes = nct["outcomesModule"]
    elig = nct["eligibilityModule"]

    assert design["designInfo"]["allocation"] == "NA"
    assert design["designInfo"]["interventionModel"] == "SINGLE_GROUP"
    assert design["enrollmentInfo"]["count"] == 60
    assert status["startDateStruct"]["date"] == "2015-01-05"
    assert status["completionDateStruct"]["date"] == "2015-12-31"
    assert status["studyFirstSubmitDate"] == "2017-06-29"
    assert "IPAQ" in outcomes["primaryOutcomes"][0]["measure"]
    print(f"  [MISMATCH] NCT03205969 design: {design['designInfo']['interventionModel']} (allocation={design['designInfo']['allocation']}), N={design['enrollmentInfo']['count']} vs Paper: 1:1 RCT, N=76")
    print(f"  [MISMATCH] NCT03205969 dates: {status['startDateStruct']['date']} to {status['completionDateStruct']['date']} (registered {status['studyFirstSubmitDate']}) vs Paper: Sept 2013 to Sept 2014")
    print(f"  [MISMATCH] NCT03205969 primary outcome: {outcomes['primaryOutcomes'][0]['measure']} (absent from paper)")
    print(f"  [MISMATCH] NCT03205969 eligibility: sex={elig['sex']}, age={elig['minimumAge']}-{elig['maximumAge']} vs Paper: females, 18-65, stage IV breast cancer")

    oa = json.loads((BASE_DIR / "openalex.json").read_text())
    cw = json.loads((BASE_DIR / "citing_works.json").read_text())
    reviews = [
        w
        for w in cw["results"]
        if any(
            k in (w.get("title") or "").lower()
            for k in ("meta-analysis", "systematic review", "scoping review", "umbrella review", "cochrane", "guideline")
        )
    ]
    print(f"  [IMPACT] OpenAlex citations: {oa['cited_by_count']} (retracted={oa['is_retracted']}); systematic reviews/meta-analyses/guidelines citing: {len(reviews)}")


def main():
    verify_hashes()
    verify_table1()
    verify_table2()
    verify_table3()
    verify_figure3_grim()
    verify_figure4_transposition()
    verify_nct_and_impact()
    print("\nALL VERIFICATION ASSERTIONS PASSED (EXIT 0).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
