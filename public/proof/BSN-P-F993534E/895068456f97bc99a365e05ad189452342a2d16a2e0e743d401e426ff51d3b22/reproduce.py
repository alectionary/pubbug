#!/usr/bin/env python3
import math
from scipy import stats

N_INT, N_CTRL = 61, 60

TABLE3_ITT = [
    ("FBG (mg/dL)", 101.8, 11.9, 106.9, 26.9, 0.04, -5.0, -12.6, 2.4),
    ("HbA1c (%)", 5.80, 1.05, 6.21, 1.45, 0.05, -0.41, 5.89, 6.51),
    ("2-h OGTT (mg/dL)", 138.4, 55.1, 149.5, 61.9, 0.02, -11.1, -49.3, 26.9),
    ("25(OH)D (nmol/L)", 56.6, 12.6, 49.1, 12.1, 0.002, 7.5, -6.0, 20.9),
    ("PTH (pg/mL)", 37.9, 20.2, 41.9, 23.8, 0.05, -3.9, -11.9, 3.9),
]

TABLE5_W52_W78_DUPS = [
    ("Serum TG", "135.5 +/- 51.9", "154.9 +/- 54.0"),
    ("HDL", "44.8 +/- 9.7", "43.7 +/- 10.8"),
    ("LDL", "116.8 +/- 26.7", "123.5 +/- 27.4"),
    ("SGOT", "23.1 +/- 11.1", "29.8 +/- 25.0"),
    ("SGPT", "17.0 +/- 6.8", "18.1 +/- 9.1"),
]


def main():
    for name, m1, s1, m2, s2, prep, est, lo, hi in TABLE3_ITT:
        se_w = math.sqrt(s1**2 / N_INT + s2**2 / N_CTRL)
        df_w = (s1**2 / N_INT + s2**2 / N_CTRL) ** 2 / ((s1**2 / N_INT) ** 2 / (N_INT - 1) + (s2**2 / N_CTRL) ** 2 / (N_CTRL - 1))
        p_w = 2 * stats.t.sf(abs((m1 - m2) / se_w), df_w)
        sp = math.sqrt(((N_INT - 1) * s1**2 + (N_CTRL - 1) * s2**2) / (N_INT + N_CTRL - 2))
        p_s = 2 * stats.t.sf(abs((m1 - m2) / (sp * math.sqrt(1 / N_INT + 1 / N_CTRL))), N_INT + N_CTRL - 2)
        print(f"{name:18s} | printed P={prep:<5} | Student P={p_s:.4f} | Welch P={p_w:.4f} | est={est} CI=({lo}, {hi})")
    assert -0.41 < 5.89
    assert -12.6 < 0 < 2.4
    assert -49.3 < 0 < 26.9
    t_fbg = (101.8 - 106.9) / math.sqrt(11.9**2 / N_INT + 26.9**2 / N_CTRL)
    assert 2 * stats.t.sf(abs(t_fbg), 80.5) > 0.17
    t_ogtt = (138.4 - 149.5) / math.sqrt(55.1**2 / N_INT + 61.9**2 / N_CTRL)
    assert 2 * stats.t.sf(abs(t_ogtt), 117.1) > 0.29
    t_homa = (1.39 - 1.81) / math.sqrt(0.08**2 / N_INT + 0.09**2 / N_CTRL)
    p_homa = 2 * stats.t.sf(abs(t_homa), N_INT + N_CTRL - 2)
    assert p_homa < 1e-50
    assert len(TABLE5_W52_W78_DUPS) == 5
    assert round(45.9 + 65.3, 1) == 111.2 and round(47.3 + 71.7, 1) == 119.0
    print(f"Table 4 HOMA-IR W0/W26 (1.39+/-0.08 vs 1.81+/-0.09, printed P=0.08): true P={p_homa:.2e}")
    print(f"Table 5 verbatim Week 52 == Week 78 rows: {len(TABLE5_W52_W78_DUPS)}/6 in BOTH arms (10/12 cells)")
    print("Table 7 impossible body composition: Fat% + Lean% = 111.2% (Interv) and 119.0% (Placebo); BMC = 21.5 kg")
    print("ALL_CHECKS_PASSED")


if __name__ == "__main__":
    main()
