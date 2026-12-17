#!/usr/bin/env python3
from pathlib import Path
import json
import math
import numpy as np
import openpyxl
import pandas as pd
import scipy.stats as stats
import statsmodels.api as sm
import statsmodels.formula.api as smf


BASE_DIR = Path(__file__).resolve().parent
XLSX_PATH = BASE_DIR / "S1_Dataset.xlsx"


def load_dataset(path: Path) -> pd.DataFrame:
    wb = openpyxl.load_workbook(path, data_only=True)
    ws = wb["Original Data"]
    headers = [ws.cell(1, c).value for c in range(1, ws.max_column + 1)]
    headers[12] = "ExeCarlorie_Kcal"
    headers[13] = "ExeCarlorie_KJ"
    rows = [
        [ws.cell(r, c).value for c in range(1, ws.max_column + 1)]
        for r in range(2, 28)
    ]
    return pd.DataFrame(rows, columns=headers)


def verify_table1(df: pd.DataFrame) -> list[dict]:
    hiit = df[df["Group"] == 0]
    mvct = df[df["Group"] == 1]
    specs = [
        ("Weekly training time (min)", lambda d: d["Total Traing time"] / 5.0, 66.0, 4.0, 148.0, 12.0, 0.000),
        ("Total training time (min)", lambda d: d["Total Traing time"], 332.0, 21.0, 740.0, 58.0, 0.000),
        ("Workload (w)", lambda d: d["Training Power"], 214.0, 37.0, 114.0, 17.0, 0.000),
        ("HR (bpm)", lambda d: d["TrainingHR"], 162.0, 8.0, 158.0, 12.0, 0.009),
        ("HR/HRmax (%)", lambda d: d["%TrainingHR/HRmax"], 86.0, 4.0, 84.0, 4.0, 0.072),
        ("RPE", lambda d: d["Training RPE"], 14.0, 1.0, 15.0, 1.0, 0.035),
        ("Total EE (KJ)", lambda d: d["ExeCarlorie_KJ"], 12919.0, 2159.0, 26125.0, 2986.0, 0.000),
        ("Total EE (Kcal)", lambda d: d["ExeCarlorie_Kcal"], 3088.0, 516.0, 6244.0, 714.0, 0.000),
    ]
    results = []
    for label, fn, rh_m, rh_s, rm_m, rm_s, rp in specs:
        x = fn(hiit).dropna().astype(float)
        y = fn(mvct).dropna().astype(float)
        t_eq, p_eq = stats.ttest_ind(x, y, equal_var=True)
        _, p_welch = stats.ttest_ind(x, y, equal_var=False)
        _, p_mw = stats.mannwhitneyu(x, y, alternative="two-sided")
        se_round = math.sqrt((rh_s ** 2 + rm_s ** 2) / 13.0)
        p_round = float(2.0 * (1.0 - stats.t.cdf(abs(rh_m - rm_m) / se_round, 24)))
        results.append(
            {
                "variable": label,
                "hiit_mean": float(x.mean()),
                "hiit_sd": float(x.std(ddof=1)),
                "mvct_mean": float(y.mean()),
                "mvct_sd": float(y.std(ddof=1)),
                "reported_p": rp,
                "raw_p_student": float(p_eq),
                "raw_p_welch": float(p_welch),
                "raw_p_mw": float(p_mw),
                "rounded_summary_p": p_round,
                "t_student": float(t_eq),
            }
        )
    hr_row = [r for r in results if r["variable"] == "HR (bpm)"][0]
    assert abs(hr_row["raw_p_student"] - 0.2944) < 0.001
    assert abs(hr_row["raw_p_welch"] - 0.2955) < 0.001
    assert abs(hr_row["rounded_summary_p"] - 0.3273) < 0.001
    assert hr_row["reported_p"] == 0.009
    return results


def verify_tables_2_and_3(df: pd.DataFrame) -> list[dict]:
    specs = [
        ("Weight (kg)", "PreWt", "PtWt", 1.0, (0.530, 0.04, 0.010, 0.25), (0.6, 1.5, 0.163, -1.3, 1.9, 0.034, 0.397)),
        ("BMI (kg/m2)", "Pre_BMI", "PtBMI", 1.0, (0.352, 0.04, 0.009, 0.25), (0.2, 0.5, 0.163, -0.5, 0.7, 0.034, 0.963)),
        ("MM (kg)", "Pre_Muscle", "Post_Muscle", 1.0, (0.409, 0.03, 0.437, 0.03), (0.3, 0.6, 0.152, 0.0, 0.9, 0.977, 0.063)),
        ("FM (kg)", "Pre_Fatmass", "Post_Fatmass", 1.0, (0.124, 0.10, 0.012, 0.23), (0.3, 2.6, 0.514, -1.2, 1.1, 0.002, 0.811)),
        ("PBF (%)", "Pre_PBF", "Post_PBF", 1.0, (0.162, 0.08, 0.053, 0.15), (0.2, 3.5, 0.713, -1.1, 1.4, 0.016, 0.733)),
        ("TC (mmol/L)", "Pre_TC", "Post_TC", 1.0, (0.990, 0.00, 0.994, 0.00), (0.0, 0.9, 0.998, 0.0, 0.7, 0.988, 0.897)),
        ("HDL-C (mmol/L)", "Pre_HDL", "Pt_HDL", 1.0, (0.811, 0.00, 0.255, 0.05), (0.0, 0.1, 0.254, 0.0, 0.2, 0.579, 0.648)),
        ("LDL-C (mmol/L)", "Pre_LDL", "Pt_LDL", 1.0, (0.921, 0.00, 0.825, 0.00), (0.0, 0.8, 0.839, 0.0, 0.6, 0.922, 0.576)),
        ("TG (mmol/L)", "Pre_TG", "Post_TG", 1.0, (0.886, 0.00, 0.418, 0.03), (-0.1, 0.4, 0.457, 0.1, 0.4, 0.669, 0.240)),
        ("Testosterone (ng/dL)", "Pre_Testo", "Pt_Testos", 28.842, (0.071, 0.14, 0.665, 0.01), (-2.7, 6.2, 0.285, -1.7, 5.1, 0.507, 0.818)),
        ("Estradiol (pg/mL)", "Pre_E2", "Pt_E2", 1.0, (0.035, 0.19, 0.882, 0.00), (-77.9, 138.0, 0.276, -63.5, 168.6, 0.565, 0.871)),
        ("VO2peak (ml/min/kg)", "R_PreVO2max", "R_PtVO2max", 1.0, (0.000, 0.41, 0.307, 0.04), (2.3, 3.7, 0.046, 3.8, 3.9, 0.004, 0.701)),
    ]
    rows = []
    for label, c_pre, c_post, scale, rep_t2, rep_t3 in specs:
        sub = df[["Group", c_pre, c_post]].dropna().copy()
        sub["pre"] = sub[c_pre].astype(float) * scale
        sub["post"] = sub[c_post].astype(float) * scale
        sub["delta"] = sub["post"] - sub["pre"]
        sub["pre_c"] = sub["pre"] - sub["pre"].mean()
        h = sub[sub["Group"] == 0]
        m = sub[sub["Group"] == 1]
        nh, nm = len(h), len(m)

        _, ph_rel = stats.ttest_rel(h["post"], h["pre"])
        _, pm_rel = stats.ttest_rel(m["post"], m["pre"])
        _, p_mw_d = stats.mannwhitneyu(h["delta"], m["delta"], alternative="two-sided")

        sse = float(((h["delta"] - h["delta"].mean()) ** 2).sum() + ((m["delta"] - m["delta"].mean()) ** 2).sum())
        df_err = nh + nm - 2
        mse = sse / df_err
        gm = 0.5 * (float(h["delta"].mean()) + float(m["delta"].mean()))
        ss_time = (gm ** 2) / (0.25 * (1.0 / nh + 1.0 / nm))
        f_time = ss_time / mse
        p_time = float(1.0 - stats.f.cdf(f_time, 1, df_err))
        eta_time = ss_time / (ss_time + sse)

        ss_inter = ((float(h["delta"].mean()) - float(m["delta"].mean())) ** 2) / (1.0 / nh + 1.0 / nm)
        f_inter = ss_inter / mse
        p_inter = float(1.0 - stats.f.cdf(f_inter, 1, df_err))
        eta_inter = ss_inter / (ss_inter + sse)

        m_anc = smf.ols("delta ~ C(Group) + pre", data=sub).fit()
        aov_anc = sm.stats.anova_lm(m_anc, typ=3)
        p_anc = float(m_anc.pvalues["C(Group)[T.1]"])
        adj_diff = float(m_anc.params["C(Group)[T.1]"])
        ci_lo, ci_hi = [float(v) for v in m_anc.conf_int().loc["C(Group)[T.1]"]]
        eta_anc = float(aov_anc.loc["C(Group)", "sum_sq"] / (aov_anc.loc["C(Group)", "sum_sq"] + aov_anc.loc["Residual", "sum_sq"]))

        m_ctr = smf.ols("delta ~ C(Group) * pre_c", data=sub).fit()
        p_ctr = float(m_ctr.pvalues["C(Group)[T.1]"])

        m_uncent = smf.ols("delta ~ C(Group) * pre", data=sub).fit()
        aov_uncent = sm.stats.anova_lm(m_uncent, typ=3)
        p_uncent_grp = float(aov_uncent.loc["C(Group)", "PR(>F)"])
        p_homog_slopes = float(aov_uncent.loc["C(Group):pre", "PR(>F)"])

        rows.append(
            {
                "variable": label,
                "n_hiit": nh,
                "n_mvct": nm,
                "hiit_pre_mean": float(h["pre"].mean()),
                "hiit_pre_sd": float(h["pre"].std(ddof=1)),
                "hiit_post_mean": float(h["post"].mean()),
                "hiit_post_sd": float(h["post"].std(ddof=1)),
                "mvct_pre_mean": float(m["pre"].mean()),
                "mvct_pre_sd": float(m["pre"].std(ddof=1)),
                "mvct_post_mean": float(m["post"].mean()),
                "mvct_post_sd": float(m["post"].std(ddof=1)),
                "hiit_delta_mean": float(h["delta"].mean()),
                "hiit_delta_sd": float(h["delta"].std(ddof=1)),
                "rep_hiit_delta_sd": rep_t3[1],
                "hiit_pa_raw": float(ph_rel),
                "rep_hiit_pa": rep_t3[2],
                "mvct_delta_mean": float(m["delta"].mean()),
                "mvct_delta_sd": float(m["delta"].std(ddof=1)),
                "rep_mvct_delta_sd": rep_t3[4],
                "mvct_pa_raw": float(pm_rel),
                "rep_mvct_pa": rep_t3[5],
                "rm_time_p": p_time,
                "rep_time_p": rep_t2[0],
                "rm_time_eta2": eta_time,
                "rep_time_eta2": rep_t2[1],
                "rm_inter_p": p_inter,
                "rep_inter_p": rep_t2[2],
                "rm_inter_eta2": eta_inter,
                "rep_inter_eta2": rep_t2[3],
                "ancova_adj_diff_m_minus_h": adj_diff,
                "ancova_ci_lo": ci_lo,
                "ancova_ci_hi": ci_hi,
                "ancova_p": p_anc,
                "ancova_eta2": eta_anc,
                "centered_int_p": p_ctr,
                "mw_delta_p": float(p_mw_d),
                "uncentered_int_grp_p": p_uncent_grp,
                "rep_table3_pb": rep_t3[6],
                "homogeneity_slopes_p": p_homog_slopes,
            }
        )

    by_name = {r["variable"]: r for r in rows}

    for var in ["Weight (kg)", "BMI (kg/m2)", "FM (kg)", "PBF (%)"]:
        r = by_name[var]
        assert r["ancova_p"] < 0.025
        assert r["centered_int_p"] < 0.025
        assert r["homogeneity_slopes_p"] > 0.20
        assert abs(r["uncentered_int_grp_p"] - r["rep_table3_pb"]) < 0.002

    exact_matches = [
        "Weight (kg)",
        "BMI (kg/m2)",
        "MM (kg)",
        "FM (kg)",
        "PBF (%)",
        "TC (mmol/L)",
        "LDL-C (mmol/L)",
        "TG (mmol/L)",
        "Estradiol (pg/mL)",
        "VO2peak (ml/min/kg)",
    ]
    for var in exact_matches:
        r = by_name[var]
        assert abs(r["uncentered_int_grp_p"] - r["rep_table3_pb"]) < 0.003

    assert abs(by_name["FM (kg)"]["hiit_delta_sd"] - 1.668) < 0.01
    assert abs(by_name["PBF (%)"]["hiit_delta_sd"] - 1.840) < 0.01

    t_fm_max = 0.35 / (2.55 / math.sqrt(13.0))
    p_fm_min = float(2.0 * (1.0 - stats.t.cdf(t_fm_max, 12)))
    assert p_fm_min > 0.62 and by_name["FM (kg)"]["rep_hiit_pa"] == 0.514

    t_pbf_max = 0.25 / (3.45 / math.sqrt(13.0))
    p_pbf_min = float(2.0 * (1.0 - stats.t.cdf(t_pbf_max, 12)))
    assert p_pbf_min > 0.79 and by_name["PBF (%)"]["rep_hiit_pa"] == 0.713

    assert by_name["Testosterone (ng/dL)"]["n_hiit"] == 12
    assert by_name["Testosterone (ng/dL)"]["n_mvct"] == 12
    assert by_name["Estradiol (pg/mL)"]["n_hiit"] == 12
    assert by_name["Estradiol (pg/mL)"]["n_mvct"] == 12

    f_wt_rep = stats.f.isf(0.530, 1, 24)
    eta_wt_from_rep_p = float(f_wt_rep / (f_wt_rep + 24.0))
    assert eta_wt_from_rep_p < 0.02 and by_name["Weight (kg)"]["rep_time_eta2"] == 0.04

    f_vo2_from_eta = 24.0 * 0.41 / 0.59
    p_vo2_from_eta = float(stats.f.sf(f_vo2_from_eta, 1, 24))
    assert p_vo2_from_eta < 0.001

    return rows


def verify_other_claims(df: pd.DataFrame) -> dict:
    out = {}

    vo2_pct = {}
    for g, gname in [(0, "HIIT"), (1, "MVCT")]:
        sub = df[df["Group"] == g]
        rel_indiv = float(((sub["R_PtVO2max"] - sub["R_PreVO2max"]) / sub["R_PreVO2max"] * 100.0).mean())
        rel_ratio = float((sub["R_PtVO2max"].mean() - sub["R_PreVO2max"].mean()) / sub["R_PreVO2max"].mean() * 100.0)
        met_d = (sub["R_PtVO2max"] - sub["R_PreVO2max"]) / 3.5
        vo2_pct[gname] = {
            "mean_indiv_pct": rel_indiv,
            "ratio_means_pct": rel_ratio,
            "met_mean": float(met_d.mean()),
            "met_sd": float(met_d.std(ddof=1)),
            "met_sem": float(met_d.std(ddof=1) / math.sqrt(len(met_d))),
        }
    assert abs(vo2_pct["HIIT"]["ratio_means_pct"] - 7.10) < 0.05
    assert abs(vo2_pct["MVCT"]["ratio_means_pct"] - 11.98) < 0.05
    assert abs(vo2_pct["HIIT"]["met_sem"] - 0.29) < 0.01
    assert abs(vo2_pct["MVCT"]["met_sem"] - 0.31) < 0.01
    out["vo2peak_pct_and_mets"] = vo2_pct

    corrs = {}
    for label, pre, post, rep_r, rep_p in [
        ("Weight", "PreWt", "PtWt", -0.55, 0.005),
        ("BMI", "Pre_BMI", "PtBMI", -0.55, 0.005),
        ("FM", "Pre_Fatmass", "Post_Fatmass", -0.54, 0.007),
        ("PBF", "Pre_PBF", "Post_PBF", -0.43, 0.038),
    ]:
        d = df[post] - df[pre]
        r_all, p_all = stats.pearsonr(df["ExeCarlorie_KJ"], d)
        r_h, p_h = stats.pearsonr(df.loc[df["Group"] == 0, "ExeCarlorie_KJ"], d[df["Group"] == 0])
        r_m, p_m = stats.pearsonr(df.loc[df["Group"] == 1, "ExeCarlorie_KJ"], d[df["Group"] == 1])
        corrs[label] = {
            "reported_r": rep_r,
            "reported_p": rep_p,
            "raw_all_r": float(r_all),
            "raw_all_p": float(p_all),
            "hiit_r": float(r_h),
            "hiit_p": float(p_h),
            "mvct_r": float(r_m),
            "mvct_p": float(p_m),
        }
    assert corrs["PBF"]["raw_all_p"] > 0.20
    for k in corrs:
        assert corrs[k]["hiit_p"] > 0.05 and corrs[k]["mvct_p"] > 0.05
    out["ee_correlations"] = corrs

    paes = {}
    for col in ["Pre_PAES", "PAES_wk1", "PAES_wk2", "PAES_wk3", "PAES_wk4", "PAES_wk5", "Pt_PAES"]:
        x = df.loc[df["Group"] == 0, col].astype(float)
        y = df.loc[df["Group"] == 1, col].astype(float)
        _, p_t = stats.ttest_ind(x, y, equal_var=True)
        entry = {
            "hiit_mean": float(x.mean()),
            "hiit_sd": float(x.std(ddof=1)),
            "mvct_mean": float(y.mean()),
            "mvct_sd": float(y.std(ddof=1)),
            "ttest_p": float(p_t),
        }
        if col != "Pre_PAES":
            m = smf.ols(f"{col} ~ C(Group) + Pre_PAES", data=df).fit()
            entry["ancova_adj_pre_p"] = float(m.pvalues["C(Group)[T.1]"])
            entry["ancova_coef_m_minus_h"] = float(m.params["C(Group)[T.1]"])
        paes[col] = entry
    df_tmp = df.copy()
    df_tmp["PAES_mean"] = df_tmp[["PAES_wk1", "PAES_wk2", "PAES_wk3", "PAES_wk4", "PAES_wk5"]].mean(axis=1)
    m_pm = smf.ols("PAES_mean ~ C(Group) + Pre_PAES", data=df_tmp).fit()
    paes["PAES_wk1_to_5_mean"] = {
        "ancova_adj_pre_p": float(m_pm.pvalues["C(Group)[T.1]"]),
        "ancova_coef_m_minus_h": float(m_pm.params["C(Group)[T.1]"]),
    }
    assert paes["PAES_wk1_to_5_mean"]["ancova_adj_pre_p"] < 0.01
    assert paes["Pt_PAES"]["ancova_adj_pre_p"] > 0.50
    out["paes"] = paes

    out["inclusion_checks"] = {
        "pbf_under_30": df[df["Pre_PBF"] < 30.0][["Code", "Group", "Pre_PBF", "Pre_BMI"]].to_dict("records"),
        "age_over_30": df[df["Age"] > 30][["Code", "Group", "Age"]].to_dict("records"),
        "bmi_under_25_count": int((df["Pre_BMI"] < 25.0).sum()),
        "bmi_ge_30_count": int((df["Pre_BMI"] >= 30.0).sum()),
        "mvct_age_sd_raw": float(df.loc[df["Group"] == 1, "Age"].std(ddof=1)),
        "mvct_age_sd_reported": 1.9,
        "hiit_weekly_kcal_raw": float((df.loc[df["Group"] == 0, "ExeCarlorie_Kcal"] / 5.0).mean()),
        "hiit_weekly_kcal_sd_raw": float((df.loc[df["Group"] == 0, "ExeCarlorie_Kcal"] / 5.0).std(ddof=1)),
    }
    assert len(out["inclusion_checks"]["pbf_under_30"]) == 2
    assert len(out["inclusion_checks"]["age_over_30"]) == 1

    same = df[(df["PreBld_stage"] == df["PostBld_stage"]) & df["PreBld_stage"].notna()]
    horm_sub = {}
    for col_pre, col_post, name in [("Pre_Testo", "Pt_Testos", "Testosterone"), ("Pre_E2", "Pt_E2", "Estradiol")]:
        sub = same[["Group", col_pre, col_post]].dropna().copy()
        sub["d"] = sub[col_post].astype(float) - sub[col_pre].astype(float)
        sh, sm_ = sub[sub["Group"] == 0], sub[sub["Group"] == 1]
        nh, nm = len(sh), len(sm_)
        sse = float(((sh["d"] - sh["d"].mean()) ** 2).sum() + ((sm_["d"] - sm_["d"].mean()) ** 2).sum())
        mse = sse / (nh + nm - 2)
        gm = 0.5 * (float(sh["d"].mean()) + float(sm_["d"].mean()))
        ss_t = (gm ** 2) / (0.25 * (1.0 / nh + 1.0 / nm))
        p_t = float(1.0 - stats.f.cdf(ss_t / mse, 1, nh + nm - 2))
        eta_t = ss_t / (ss_t + sse)
        horm_sub[name] = {"n_hiit": nh, "n_mvct": nm, "rm_time_p": p_t, "rm_time_eta2": eta_t}
    out["menstrual_matched_hormones"] = horm_sub

    normality = {}
    for col in ["Age", "Pre_Testo", "Pt_Testos", "Pre_E2", "Pt_E2"]:
        vals = df[col].dropna().astype(float)
        _, sw_p = stats.shapiro(vals)
        _, ks_p = stats.kstest((vals - vals.mean()) / vals.std(ddof=1), "norm")
        normality[col] = {
            "shapiro_p": float(sw_p),
            "ks_p": float(ks_p),
            "skew": float(stats.skew(vals)),
        }
    assert normality["Pre_E2"]["shapiro_p"] < 0.001
    out["normality_violations"] = normality

    return out


def main() -> None:
    df = load_dataset(XLSX_PATH)
    assert len(df) == 26
    assert int((df["Group"] == 0).sum()) == 13
    assert int((df["Group"] == 1).sum()) == 13

    t1 = verify_table1(df)
    t23 = verify_tables_2_and_3(df)
    other = verify_other_claims(df)

    summary = {
        "table1": t1,
        "tables2_3": t23,
        "other": other,
    }
    out_json = BASE_DIR / "verification_results.json"
    out_json.write_text(json.dumps(summary, indent=2))

    print("ALL FORENSIC VERIFICATION ASSERTIONS PASSED (EXIT 0).")
    print("\n--- KEY HEADLINE PROOF: TABLE 3 BODY-COMPOSITION ANCOVA INVERSION ---")
    for r in t23:
        if r["variable"] in ["Weight (kg)", "BMI (kg/m2)", "FM (kg)", "PBF (%)"]:
            print(
                f"{r['variable']:14s} | True ANCOVA adj_diff={r['ancova_adj_diff_m_minus_h']:+6.2f} "
                f"[{r['ancova_ci_lo']:+6.2f}, {r['ancova_ci_hi']:+6.2f}] p={r['ancova_p']:.4f} (eta2={r['ancova_eta2']:.3f}) | "
                f"RM-ANOVA inter p={r['rm_inter_p']:.4f} | "
                f"Uncentered Group*Pre p(at Pre=0)={r['uncentered_int_grp_p']:.3f} == Reported p^b={r['rep_table3_pb']:.3f}"
            )
    print("\n--- TABLE 1 AUTOMATED TRIGGER (HR) ---")
    hr = [r for r in t1 if r["variable"] == "HR (bpm)"][0]
    print(
        f"HR (bpm): HIIT={hr['hiit_mean']:.2f}±{hr['hiit_sd']:.2f}, MVCT={hr['mvct_mean']:.2f}±{hr['mvct_sd']:.2f} | "
        f"raw Student p={hr['raw_p_student']:.4f}, Welch p={hr['raw_p_welch']:.4f}, MW p={hr['raw_p_mw']:.4f} vs Reported p={hr['reported_p']:.3f}"
    )


if __name__ == "__main__":
    main()
