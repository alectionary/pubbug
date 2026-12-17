import math
from scipy import stats

N_CUR = 70
N_DIC = 69

WBC_DIFF = [
    ("Curcumin Before", 48.67, 28.58, 3.57, 3.96, 0.0),
    ("Curcumin After", 49.08, 28.99, 3.39, 4.06, 0.0),
    ("Diclofenac Before", 48.85, 28.30, 3.61, 4.03, 0.0),
    ("Diclofenac After", 49.81, 29.19, 3.52, 4.09, 0.0),
]

RBC_COLS = [
    ("Curcumin Before", 70, (14.67, 0.37), (5.01, 0.32), (44.79, 2.72), (80.56, 3.13), (29.02, 1.34), (33.62, 0.89)),
    ("Curcumin After", 70, (14.67, 0.36), (5.06, 0.31), (45.06, 2.51), (80.91, 2.91), (29.23, 1.23), (33.66, 0.82)),
    ("Diclofenac Before", 69, (14.67, 0.35), (5.06, 0.34), (44.86, 2.88), (81.20, 3.47), (29.17, 1.52), (33.68, 0.97)),
    ("Diclofenac After", 69, (14.74, 0.37), (5.12, 0.36), (45.38, 2.77), (81.50, 3.45), (29.29, 1.39), (33.74, 0.97)),
]


def cs_product_bounds(mx, sx, my, sy, n, scale, h=0.005):
    fac = (n - 1.0) / n
    lo = ((mx - h) * (my - h) - fac * (sx + h) * (sy + h)) / scale
    hi = ((mx + h) * (my + h) + fac * (sx + h) * (sy + h)) / scale
    return lo, hi


def main():
    for col, neut, lymph, eos, mono, baso in WBC_DIFF:
        total = neut + lymph + eos + mono + baso
        deficit = 100.0 - total
        print(f"WBC {col:18s}: sum={total:.2f}% (missing {deficit:.2f}%)")
        assert deficit > 13.0

    wintrobe_fails = 0
    for col, n, hb, rbc, pcv, mcv, mch, mchc in RBC_COLS:
        lo, hi = cs_product_bounds(rbc[0], rbc[1], mcv[0], mcv[1], n, 10.0)
        assert pcv[0] - 0.005 > hi
        wintrobe_fails += 1
        print(f"PCV {col:18s}: rep={pcv[0]:.2f} vs CS=[{lo:.3f}, {hi:.3f}] (+{pcv[0]-hi:.3f})")

        lo, hi = cs_product_bounds(mcv[0], mcv[1], mchc[0], mchc[1], n, 100.0)
        assert mch[0] - 0.005 > hi
        wintrobe_fails += 1
        print(f"MCH {col:18s}: rep={mch[0]:.2f} vs CS=[{lo:.3f}, {hi:.3f}] (+{mch[0]-hi:.3f})")

        lo, hi = cs_product_bounds(pcv[0], pcv[1], mchc[0], mchc[1], n, 100.0)
        assert hb[0] + 0.005 < lo
        wintrobe_fails += 1
        print(f"Hb1 {col:18s}: rep={hb[0]:.2f} vs CS=[{lo:.3f}, {hi:.3f}] ({hb[0]-lo:+.3f})")

        lo, hi = cs_product_bounds(rbc[0], rbc[1], mch[0], mch[1], n, 10.0)
        assert (hb[0] + 0.005 < lo) or (hb[0] - 0.005 > hi)
        wintrobe_fails += 1
        print(f"Hb2 {col:18s}: rep={hb[0]:.2f} vs CS=[{lo:.3f}, {hi:.3f}]")
    assert wintrobe_fails == 16

    exact_vas_chg = 2.20 - 7.84
    assert abs(exact_vas_chg - (-5.93)) > 0.28

    sp = math.sqrt(((N_CUR - 1) * 0.99**2 + (N_DIC - 1) * 0.88**2) / (N_CUR + N_DIC - 2))
    t_vas = (-5.93 - (-5.61)) / (sp * math.sqrt(1.0 / N_CUR + 1.0 / N_DIC))
    p_vas = float(2.0 * stats.t.sf(abs(t_vas), N_CUR + N_DIC - 2))
    print(f"VAS Day 28 Change: exact={exact_vas_chg:.2f} vs rep=-5.93; printed t={t_vas:.3f}, P={p_vas:.4f} vs rep 0.82")
    assert p_vas < 0.05

    r_dic = (0.73**2 + 0.88**2 - 0.61**2) / (2 * 0.73 * 0.88)
    r_cur = (0.63**2 + 0.99**2 - 0.81**2) / (2 * 0.63 * 0.99)
    print(f"Fig 2 r: Diclofenac={r_dic:.4f} (rep 0.73), Curcumin={r_cur:.4f} (rep 0.50)")
    assert abs(r_dic - 0.73) < 0.005
    assert r_cur > 0.56

    print("ALL ASSERTIONS PASSED (20/20 Table 7 hematology violations + 3x VAS Day 28 contradiction)")


if __name__ == "__main__":
    main()
