#!/usr/bin/env python3
from collections import Counter
from math import comb, lgamma, log
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np
from scipy import stats
from scipy.optimize import linear_sum_assignment


BASE_DIR = Path(__file__).resolve().parent
XML_PATH = BASE_DIR / "PMC5463388.1.xml"


def text_of(element: ET.Element) -> str:
    return " ".join("".join(element.itertext()).split())


def anova_from_summary(means, sds, ns):
    k = len(means)
    total_n = sum(ns)
    grand_mean = sum(m * n for m, n in zip(means, ns)) / total_n
    ss_between = sum(n * (m - grand_mean) ** 2 for m, n in zip(means, ns))
    ss_within = sum((n - 1) * (s ** 2) for s, n in zip(sds, ns))
    df_b = k - 1
    df_w = total_n - k
    ms_b = ss_between / df_b
    ms_w = ss_within / df_w
    f_stat = ms_b / ms_w
    p_val = float(stats.f.sf(f_stat, df_b, df_w))
    return f_stat, p_val, df_b, df_w, ms_w


def welch_anova_from_summary(means, sds, ns):
    k = len(means)
    weights = [n / (s ** 2) for n, s in zip(ns, sds)]
    w_sum = sum(weights)
    x_bar = sum(w * m for w, m in zip(weights, means)) / w_sum
    num = sum(w * (m - x_bar) ** 2 for w, m in zip(weights, means)) / (k - 1)
    lam = sum(((1.0 - w / w_sum) ** 2) / (n - 1) for w, n in zip(weights, ns))
    den = 1.0 + (2.0 * (k - 2) / (k ** 2 - 1)) * lam
    f_welch = num / den
    df2 = (k ** 2 - 1) / (3.0 * lam)
    p_welch = float(stats.f.sf(f_welch, k - 1, df2))
    return f_welch, p_welch, k - 1, df2


def anova_rounding_bounds(means, sds, ns, delta=0.05):
    p_min = 1.0
    p_max = 0.0
    for dm0 in (-delta, delta):
        for dm1 in (-delta, delta):
            for dm2 in (-delta, delta):
                for ds0 in (-delta, delta):
                    for ds1 in (-delta, delta):
                        for ds2 in (-delta, delta):
                            mm = [means[0] + dm0, means[1] + dm1, means[2] + dm2]
                            ss = [sds[0] + ds0, sds[1] + ds1, sds[2] + ds2]
                            _, p_val, _, _, _ = anova_from_summary(mm, ss, ns)
                            if p_val < p_min:
                                p_min = p_val
                            if p_val > p_max:
                                p_max = p_val
    return p_min, p_max


def ffh_2x3_exact(counts, ns):
    row1 = sum(counts)
    total_n = sum(ns)

    def hyper_prob(c0, c1, c2):
        return comb(ns[0], c0) * comb(ns[1], c1) * comb(ns[2], c2) / comb(total_n, row1)

    p_obs = hyper_prob(counts[0], counts[1], counts[2])
    p_exact = 0.0
    for c0 in range(max(0, row1 - ns[1] - ns[2]), min(ns[0], row1) + 1):
        for c1 in range(max(0, row1 - c0 - ns[2]), min(ns[1], row1 - c0) + 1):
            c2 = row1 - c0 - c1
            pr = hyper_prob(c0, c1, c2)
            if pr <= p_obs + 1e-12:
                p_exact += pr
    return p_exact


def parse_table4(root):
    table_wraps = root.findall(".//table-wrap")
    tw4 = table_wraps[3]
    groups = {}
    current = None
    for tr in tw4.findall(".//tbody/tr"):
        cells = [text_of(c) for c in tr]
        if len(cells) == 1:
            current = cells[0]
            groups[current] = []
        elif len(cells) >= 7:
            groups[current].append(
                {
                    "case": cells[0],
                    "mic": float(cells[1]),
                    "genotype": cells[2],
                    "cci": int(cells[3]),
                    "bact": cells[4],
                    "shock": cells[5],
                    "outcome": cells[6],
                }
            )
    return groups


def main():
    assert XML_PATH.exists(), f"Missing XML file: {XML_PATH}"
    tree = ET.parse(XML_PATH)
    root = tree.getroot()
    ns = [33, 6, 33]

    print("=================================================================")
    print("FORENSIC VERIFICATION: PMC5463388 (10.1186/s12879-017-2502-x)")
    print("=================================================================")

    print("\n[1] TABLE 2 CONTINUOUS VARIABLES (3-ARM ONE-WAY ANOVA, N=33,6,33)")
    continuous_rows = [
        ("Age", [68.8, 75.3, 65.2], [14.4, 6.6, 16.9], 0.281),
        ("CCI", [4.7, 4.7, 4.5], [3.0, 1.0, 3.0], 0.951),
        ("APACHE II", [12.9, 16.5, 16.6], [2.9, 6.4, 5.6], 0.298),
    ]
    for name, means, sds, rep_p in continuous_rows:
        f_stat, p_val, df_b, df_w, ms_w = anova_from_summary(means, sds, ns)
        p_lo, p_hi = anova_rounding_bounds(means, sds, ns)
        fw, pw, df1w, df2w = welch_anova_from_summary(means, sds, ns)
        t_eq, p_eq = stats.ttest_ind_from_stats(means[0], sds[0], ns[0], means[2], sds[2], ns[2], equal_var=True)
        t_w, p_w = stats.ttest_ind_from_stats(means[0], sds[0], ns[0], means[2], sds[2], ns[2], equal_var=False)
        sds_as_sem = [s * np.sqrt(n) for s, n in zip(sds, ns)]
        _, p_sem, _, _, _ = anova_from_summary(means, sds_as_sem, ns)
        in_bounds = p_lo <= rep_p <= p_hi
        print(
            f"  {name:10s}: F({df_b},{df_w})={f_stat:.4f}, p={p_val:.6f} "
            f"(bounds [{p_lo:.6f}, {p_hi:.6f}]), reported={rep_p:.3f}, "
            f"consistent={in_bounds}, Welch_p={pw:.6f}, PTZ_vs_ERT_t={t_eq:.4f} (p={p_eq:.6f}), "
            f"if_SEM_p={p_sem:.6f}"
        )
        if name == "APACHE II":
            assert not in_bounds
            assert p_hi < 0.01
            se_ptz_ert = np.sqrt(ms_w * (1.0 / ns[0] + 1.0 / ns[2]))
            t_bonf = (means[0] - means[2]) / se_ptz_ert
            p_raw = float(2.0 * stats.t.sf(abs(t_bonf), df_w))
            p_bonf = min(1.0, p_raw * 3.0)
            print(
                f"              Bonferroni PTZ vs ERT: diff={means[0]-means[2]:.1f}, "
                f"t({df_w})={t_bonf:.4f}, p_raw={p_raw:.6f}, p_Bonf={p_bonf:.6f}"
            )
            assert p_bonf < 0.01
            assert p_w < 0.005
            f_ss, p_ss, _, _, _ = anova_from_summary(means, sds, [9, 2, 11])
            print(f"              Hypothetical septic-shock-only n=[9,2,11]: F={f_ss:.4f}, p={p_ss:.4f}")
        else:
            assert in_bounds

    weighted_age = sum(m * n for m, n in zip([68.8, 75.3, 65.2], ns)) / sum(ns)
    print(f"  Overall weighted mean age = {weighted_age:.2f} years (Results text claims '65 years')")
    assert abs(weighted_age - 67.69) < 0.02

    print("\n[2] TABLE 2 CATEGORICAL VARIABLES (PERCENTAGES & EXACT 2x3 FFH)")
    table2_cats = [
        ("Female", [30, 3, 26], [90.9, 50.0, 78.8], 0.049),
        ("Ischemic heart disease", [0, 0, 1], [0.0, 0.0, 3.0], 1.000),
        ("Diabetes mellitus", [12, 1, 15], [36.4, 16.7, 45.5], 0.474),
        ("Cerebrovascular accident", [5, 1, 2], [15.2, 16.7, 6.1], 0.420),
        ("Dementia", [3, 0, 2], [9.1, 0.0, 6.1], 1.000),
        ("Hemiplegia", [2, 0, 2], [6.1, 0.0, 6.1], 1.000),
        ("Congestive heart failure", [5, 1, 1], [15.2, 16.7, 3.0], 0.230),
        ("COPD", [1, 0, 1], [3.0, 0.0, 3.0], 1.000),
        ("Chronic kidney disease", [2, 0, 2], [6.1, 0.0, 6.1], 1.000),
        ("Liver cirrhosis", [2, 0, 4], [6.1, 0.0, 12.1], 0.809),
        ("Solid tumor", [6, 1, 7], [18.2, 16.7, 21.2], 1.000),
        ("Lymphoma", [1, 0, 2], [3.0, 0.0, 6.1], 1.000),
        ("None", [12, 2, 12], [36.4, 33.3, 36.4], 1.000),
        ("Bacteremia", [9, 0, 7], [27.3, 0.0, 21.2], 0.477),
        ("Septic shock", [9, 2, 11], [24.2, 33.3, 33.3], 0.928),
    ]
    pct_mismatches = []
    for name, counts, rep_pcts, rep_p in table2_cats:
        calc_pcts = [round(c / n * 100.0, 1) for c, n in zip(counts, ns)]
        p_ffh = ffh_2x3_exact(counts, ns)
        assert abs(p_ffh - rep_p) < 0.002, f"FFH mismatch on {name}: {p_ffh} vs {rep_p}"
        mismatch = any(abs(a - b) > 0.11 for a, b in zip(calc_pcts, rep_pcts))
        if mismatch:
            pct_mismatches.append((name, counts, rep_pcts, calc_pcts))
        print(
            f"  {name:25s}: cnt={counts} rep%={rep_pcts} calc%={calc_pcts} "
            f"rep_p={rep_p:.3f} FFH_p={p_ffh:.4f}"
        )
    assert len(pct_mismatches) == 1 and pct_mismatches[0][0] == "Septic shock"
    p_ffh_shock_8 = ffh_2x3_exact([8, 2, 11], ns)
    print(f"  Septic shock check: [9,2,11] gives FFH p=0.9283 (matches 0.928), [8,2,11] gives p={p_ffh_shock_8:.4f}; 9/33=27.3% != 24.2% (8/33)")

    print("\n[3] TABLE 3 & IN-TEXT 2x2 TESTS")
    t3_rows = [
        ("Clinical success", [31, 2, 32], "<0.001"),
        ("Microbiological success", [32, 2, 32], "<0.001"),
        ("Clin & micro success", [31, 2, 32], "<0.001"),
        ("28-days mortality", [2, 2, 2], "0.108"),
    ]
    for name, counts, rep_p in t3_rows:
        p_ffh = ffh_2x3_exact(counts, ns)
        print(f"  {name:25s}: cnt={counts} rep_p={rep_p:6s} FFH_p={p_ffh:.6f}")

    p_fem_2s = stats.fisher_exact([[30, 3], [26, 7]], alternative="two-sided")[1]
    p_cs_2s = stats.fisher_exact([[31, 2], [32, 1]], alternative="two-sided")[1]
    p_cs_1s = stats.fisher_exact([[31, 2], [32, 1]], alternative="less")[1]
    print(f"  Text Female PTZ vs ERT (30/33 vs 26/33): Fisher 2-sided={p_fem_2s:.4f} (reported 0.303)")
    print(f"  Text Clinical success PTZ vs ERT (31/33 vs 32/33): Fisher 2-sided={p_cs_2s:.4f}, 1-sided={p_cs_1s:.4f} (reported 0.500 -> ONE-SIDED!)")
    assert abs(p_cs_2s - 1.0) < 1e-9 and abs(p_cs_1s - 0.5) < 1e-9

    print("\n[4] TABLE 4 INDIVIDUAL PATIENT RECONSTRUCTION & CROSS-TABLE AUDIT")
    groups = parse_table4(root)
    cef = groups["A. Cefepime (N = 6)"]
    ptz = groups["B. Piperacillin/tazobactam (N = 33)"]
    ert = groups["C. Ertapenem (N = 33)"]
    assert len(cef) == 6 and len(ptz) == 33 and len(ert) == 33

    for label, rows in [("Cefepime", cef), ("PTZ", ptz), ("Ertapenem", ert)]:
        ccis = [r["cci"] for r in rows]
        bact_n = sum(1 for r in rows if r["bact"] == "Yes")
        shock_n = sum(1 for r in rows if r["shock"] == "Yes")
        succ_n = sum(1 for r in rows if r["outcome"] == "Success")
        fail_n = sum(1 for r in rows if "Failure" in r["outcome"])
        exp_n = sum(1 for r in rows if "expired" in r["outcome"].lower())
        print(
            f"  {label:10s} (n={len(rows):2d}): CCI={np.mean(ccis):.4f}+/-{np.std(ccis, ddof=1):.4f} (sum={sum(ccis)}), "
            f"Bact={bact_n} ({bact_n/len(rows)*100:.1f}%), Shock={shock_n} ({shock_n/len(rows)*100:.1f}%), "
            f"Success={succ_n} ({succ_n/len(rows)*100:.1f}%), Failure={fail_n}, Expired={exp_n}"
        )

    assert sum(1 for r in ptz if r["bact"] == "Yes") == 6
    assert sum(1 for r in ert if r["bact"] == "Yes") == 9
    assert sum(1 for r in ptz if r["shock"] == "Yes") == 9
    assert sum(1 for r in ert if r["shock"] == "Yes") == 8
    assert sum(1 for r in cef if r["shock"] == "Yes") == 2
    assert sum(1 for r in ert if r["outcome"] == "Success") == 31
    assert sum(1 for r in ert if "Failure" in r["outcome"]) == 2
    assert abs(np.mean([r["cci"] for r in ert]) - 155.0 / 33.0) < 1e-12
    assert round(155.0 / 33.0, 1) == 4.7

    ert_case_nums = [int(r["case"].split()[1]) for r in ert]
    out_of_order = [(ert_case_nums[i], ert_case_nums[i + 1]) for i in range(len(ert_case_nums) - 1) if ert_case_nums[i] > ert_case_nums[i + 1]]
    print(f"  Table 4C patient numbering disorder: {out_of_order}")
    assert out_of_order == [(23, 21)]

    print("\n[5] TABLE 4B (PTZ) vs TABLE 4C (ERTAPENEM) CLONING PROOF")
    ptz_ccis = sorted(r["cci"] for r in ptz)
    ert_ccis = sorted(r["cci"] for r in ert)
    assert ptz_ccis == ert_ccis
    cci_hist = [ptz_ccis.count(v) for v in range(11)]
    print(f"  Identical 33-element CCI multiset across integers 0..10: {cci_hist}")

    num = 1
    for c in cci_hist:
        num *= comb(2 * c, c)
    p_split_cci = num / comb(66, 33)

    p_vec = [c / 33.0 for c in cci_hist]
    log10_multinom = (
        lgamma(34) - sum(lgamma(c + 1) for c in cci_hist) + sum(c * log(p) for c, p in zip(cci_hist, p_vec))
    ) / log(10.0)

    p_rare_genos = (2.0 / 33.0) * (2.0 / 32.0) * (comb(2, 1) * comb(4, 3) * comb(1, 1) / comb(31, 5))
    p_combined = p_split_cci * p_rare_genos

    print(f"  Random 33/33 split P(identical 11-bin CCI counts) = {p_split_cci:.3e} (1 in {1.0/p_split_cci:,.0f})")
    print(f"  Multinomial P(exact CCI multiset | empirical p)   = 10^{log10_multinom:.2f}")
    print(f"  Conditional P(CTX-M-1, CTX-M-3, 5x CTX-M-27 on exact same CCIs) = {p_rare_genos:.3e} (1 in {1.0/p_rare_genos:,.0f})")
    print(f"  Conservative analytical joint P (CCI split x rare genos)        = {p_combined:.3e} (1 in {1.0/p_combined:.2e})")
    assert p_combined < 1e-10

    cost = np.zeros((33, 33))
    for i, p in enumerate(ptz):
        for j, e in enumerate(ert):
            c = 0.0
            if p["cci"] != e["cci"]:
                c += 1000.0
            if p["genotype"] != "Not tested" and p["genotype"] != e["genotype"]:
                c += 10.0
            if p["bact"] != e["bact"]:
                c += 3.0
            if p["shock"] != e["shock"]:
                c += 3.0
            if p["outcome"] != e["outcome"]:
                c += 5.0
            cost[i, j] = c
    row_ind, col_ind = linear_sum_assignment(cost)
    exact_5of5_tested = 0
    exact_4of4_untested = 0
    nonmissing_cells = 0
    matching_cells = 0
    for i, j in zip(row_ind, col_ind):
        p, e = ptz[i], ert[j]
        assert p["cci"] == e["cci"]
        nonmissing_cells += 4
        matching_cells += 1
        matching_cells += int(p["bact"] == e["bact"])
        matching_cells += int(p["shock"] == e["shock"])
        matching_cells += int(p["outcome"] == e["outcome"])
        if p["genotype"] != "Not tested":
            nonmissing_cells += 1
            matching_cells += int(p["genotype"] == e["genotype"])
            if p["genotype"] == e["genotype"] and p["bact"] == e["bact"] and p["shock"] == e["shock"] and p["outcome"] == e["outcome"]:
                exact_5of5_tested += 1
        else:
            if p["bact"] == e["bact"] and p["shock"] == e["shock"] and p["outcome"] == e["outcome"]:
                exact_4of4_untested += 1

    print(
        f"  Optimal 1-to-1 alignment: {exact_5of5_tested}/23 tested PTZ rows match 5/5 columns; "
        f"{exact_4of4_untested}/10 'Not tested' PTZ rows match 4/4 non-missing columns; "
        f"{matching_cells}/{nonmissing_cells} ({matching_cells/nonmissing_cells*100:.1f}%) non-missing cells identical"
    )
    assert exact_5of5_tested == 20
    assert exact_4of4_untested == 7
    assert matching_cells == 148 and nonmissing_cells == 155

    ptz_tested_pairs = Counter((r["cci"], r["genotype"]) for r in ptz if r["genotype"] != "Not tested")
    ert_pairs = Counter((r["cci"], r["genotype"]) for r in ert)
    covered = sum(min(v, ert_pairs[k]) for k, v in ptz_tested_pairs.items())
    print(f"  Tested PTZ (CCI, Genotype) multiset coverage inside Ertapenem: {covered}/23")
    assert covered == 22

    print("\nALL FORENSIC ASSERTIONS PASSED (EXIT 0).")


if __name__ == "__main__":
    main()
