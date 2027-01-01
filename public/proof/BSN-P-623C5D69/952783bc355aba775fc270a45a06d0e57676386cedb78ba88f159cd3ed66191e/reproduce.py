import hashlib
import math
import os
import sys

OFFICIAL_XML = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-6-biomed-math-batchA/papers/c1_PMC7329661.xml"
EXPECTED_XML_SHA256 = "490980c05d919bea46688d25566e78171ceed258883f3782057ca7bb16809dac"
Z975 = 1.959963984540054


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def betacf(a, b, x):
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < 1e-30:
        d = 1e-30
    d = 1.0 / d
    h = d
    for m in range(1, 300):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < 1e-30:
            d = 1e-30
        c = 1.0 + aa / c
        if abs(c) < 1e-30:
            c = 1e-30
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < 1e-30:
            d = 1e-30
        c = 1.0 + aa / c
        if abs(c) < 1e-30:
            c = 1e-30
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-13:
            break
    return h


def reg_inc_beta(a, b, x):
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x))
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * betacf(a, b, x) / a
    return 1.0 - bt * betacf(b, a, 1.0 - x) / b


def t_two_tailed_p(t_val, df):
    x = df / (df + t_val * t_val)
    return reg_inc_beta(df / 2.0, 0.5, x)


def f_sf(f_val, d1, d2):
    if f_val <= 0.0:
        return 1.0
    x = d2 / (d2 + d1 * f_val)
    return reg_inc_beta(d2 / 2.0, d1 / 2.0, x)


def anova_from_summary(groups):
    n_tot = sum(g[0] for g in groups)
    k = len(groups)
    grand = sum(g[0] * g[1] for g in groups) / n_tot
    ssb = sum(g[0] * (g[1] - grand) ** 2 for g in groups)
    ssw = sum((g[0] - 1) * (g[2] ** 2) for g in groups)
    f_val = (ssb / (k - 1)) / (ssw / (n_tot - k))
    return f_val, f_sf(f_val, k - 1, n_tot - k)


def main():
    xml_path = sys.argv[1] if len(sys.argv) > 1 else OFFICIAL_XML
    if os.path.exists(xml_path):
        actual = sha256_file(xml_path)
        assert actual == EXPECTED_XML_SHA256, f"XML SHA-256 mismatch: {actual}"
        print(f"SHA-256 VERIFIED PMC7329661.xml: {actual}")
    else:
        print("SHA-256 SKIPPED (file not local): PMC7329661.xml")

    print("\n1. Table 5 (captioned N=3613) silent 95.2% sample drop (n=173, k=18, df2=154):")
    for label, r2, n, k in [
        ("Claimed N=3613, k=7 ", 0.383, 3613, 7),
        ("Claimed N=3613, k=18", 0.383, 3613, 18),
        ("Actual n=173, k=18  ", 0.3825, 173, 18),
    ]:
        adj = 1.0 - (1.0 - r2) * (n - 1) / (n - k - 1)
        f_stat = (r2 / k) / ((1.0 - r2) / (n - k - 1))
        print(f"  {label}: AdjR2={adj:.4f}, F={f_stat:.4f} (printed AdjR2=0.310, F=5.300)")

    t5_finite = [
        ("Constant", 2.010, 0.046),
        ("Clinical depressive symptom", 3.103, 0.002),
        ("Sex", 2.693, 0.008),
        ("Occupation of mother", 2.714, 0.007),
        ("Region", -3.085, 0.002),
        ("Emotion-focused coping", 3.157, 0.002),
    ]
    m154 = 0
    m3605 = 0
    for name, tv, pr in t5_finite:
        p154 = t_two_tailed_p(tv, 154)
        p3605 = t_two_tailed_p(tv, 3605)
        if round(p154, 3) == pr:
            m154 += 1
        if round(p3605, 3) == pr:
            m3605 += 1
        print(f"  {name:28s}: t={tv:6.3f} | printed={pr:.3f} | p(df=154)={p154:.4f} | p(df=3605)={p3605:.4f}")
    print(f"  Exact 3-decimal (t,p) matches: {m154}/6 at df=154 vs {m3605}/6 at df=3605")

    print("\n2. Table 4 clean multi-group ANOVA controls vs 10/10 two-group Levene swap:")
    controls = [
        ("Family status (4 grp)", [(2477, 28.03, 19.15), (870, 29.76, 20.23), (197, 32.37, 20.17), (69, 30.75, 18.72)], 4.433, 0.004),
        ("Owning electronics (3 grp)", [(2941, 28.62, 19.25), (242, 33.12, 21.67), (430, 27.07, 19.53)], 7.710, 0.000),
        ("Internet before (4 grp)", [(1275, 25.16, 18.49), (1406, 28.93, 18.56), (566, 32.75, 20.02), (366, 34.19, 22.85)], 32.790, 0.000),
        ("Medicine willingness (4 grp)", [(1590, 27.79, 20.09), (277, 30.83, 19.88), (677, 29.83, 18.93), (1069, 28.89, 18.77)], 3.043, 0.028),
    ]
    for name, grps, rep_f, rep_p in controls:
        cf, cp = anova_from_summary(grps)
        print(f"  CONTROL {name:28s}: printed F={rep_f:.3f} (p={rep_p:.3f}) vs calc F={cf:.3f} (p={cp:.4f})")

    two_grp = [
        ("Sex", 1812, 25.18, 18.97, 1801, 32.34, 19.36, 3.882, 0.048),
        ("Age", 359, 23.87, 15.79, 3254, 29.27, 19.79, 23.955, 0.000),
        ("Region", 1799, 31.08, 20.21, 1814, 26.41, 18.47, 15.878, 0.000),
        ("Only child", 1813, 26.99, 18.82, 1800, 30.48, 20.01, 4.535, 0.033),
        ("Mother occupation", 49, 19.31, 13.38, 124, 29.52, 20.81, 6.213, 0.014),
        ("Family infected", 20, 44.15, 34.89, 3593, 28.65, 19.35, 28.027, 0.000),
        ("Graduation affected", 1288, 32.86, 20.55, 2325, 26.45, 18.50, 16.125, 0.000),
        ("Clinical depression", 805, 46.84, 22.71, 2808, 23.54, 14.85, 211.383, 0.000),
        ("Smartphone addiction", 844, 38.63, 21.80, 2769, 25.72, 17.67, 43.228, 0.000),
        ("Internet addiction", 218, 47.20, 27.42, 3395, 27.55, 18.25, 88.916, 0.000),
    ]
    for name, n1, m1, s1, n2, m2, s2, rep_s, rep_p in two_grp:
        df = n1 + n2 - 2
        sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
        t_val = abs(m1 - m2) / (sp * math.sqrt(1.0 / n1 + 1.0 / n2))
        p_f = f_sf(rep_s, 1, df)
        print(f"  TWO-GRP {name:22s}: printed={rep_s:7.3f} (p={rep_p:.3f}, F_1,df p={p_f:.4f}) | true |t|={t_val:6.3f} (t^2={t_val*t_val:7.2f})")

    print("\n3. Table 6 OR outside CI & Schur-complement Fisher-information SE lower bounds:")
    t6 = [
        ("Smartphone addiction", 349, 493, 458, 2313, 1.411, 1.099, 1.180),
        ("Internet addiction", 133, 85, 672, 2723, 1.844, 1.209, 2.811),
        ("Hubei Province", 16, 11, 789, 2797, 3.107, 1.252, 7.708),
        ("Urban", 491, 1308, 314, 1500, 1.324, 1.025, 1.709),
        ("Family infected", 12, 8, 793, 2800, 3.736, 1.009, 13.833),
        ("Graduation affected", 389, 899, 416, 1909, 1.310, 1.019, 1.685),
        ("Internet 1-3h vs <=1h", 298, 1108, 204, 1071, 0.414, 0.389, 0.441),
        ("Internet 3-5h vs <=1h", 162, 404, 204, 1071, 0.477, 0.449, 0.506),
        ("Internet >=5h vs <=1h", 141, 225, 204, 1071, 0.652, 0.609, 0.697),
    ]
    for name, y1, n10, y0, n00, or_rep, lo, hi in t6:
        crude = (y1 * n00) / (n10 * y0)
        se_rep = (math.log(hi) - math.log(lo)) / (2.0 * Z975)
        se_min = math.sqrt(1.0 / y1 + 1.0 / n10 + 1.0 / y0 + 1.0 / n00)
        out = not (lo <= or_rep <= hi)
        status = "OUTSIDE_CI" if out else (f"SE_VIOLATION ({se_min/se_rep:.2f}x)" if se_rep < se_min else "CLEAN_CONTROL")
        print(f"  {name:22s}: crude={crude:5.3f} rep={or_rep:5.3f} [{lo:.3f},{hi:.3f}] | SE={se_rep:.4f} vs min={se_min:.4f} -> {status}")


if __name__ == "__main__":
    main()
