import hashlib
import math
import os
import sys

OFFICIAL_XML = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-3-meta-analyses/downloads/PMC10334153/PMC10334153.xml"
EXPECTED_XML_SHA256 = "046e1ed0dfb2ab33b0615f5df7ac8d9c726f5be022973733e6b5b9876b115f88"
RONDANELLI_XML = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-3-meta-analyses/downloads/PMC7749532/PMC7749532.xml"
EXPECTED_R20_SHA256 = "d3cfb805fc9b85869a546bfac67a29c3f201e69fea46b532ff8205dd8f7376f6"
SUPP_PDF = "/Users/donncha/Library/CloudStorage/GoogleDrive-dnncha@gmail.com/My Drive/colab-storage/bunsen-forensics/dec31-neon-swarm/hostile-3-meta-analyses/downloads/PMC10334153/els_mmc1.pdf"
EXPECTED_SUPP_SHA256 = "7aa322345cbf52a493f44106ed8a37f413a8e624dbf025a1684e1e4481c7b73e"
Z975 = 1.959963984540054


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def norm_two_tailed_p(z):
    return math.erfc(abs(z) / math.sqrt(2.0))


def hedges_g(m1, s1, n1, m2, s2, n2):
    df = n1 + n2 - 2
    sp = math.sqrt(((n1 - 1) * s1 * s1 + (n2 - 1) * s2 * s2) / df)
    d = (m1 - m2) / sp
    j = 1.0 - 3.0 / (4.0 * df - 1.0)
    g = j * d
    vg = (n1 + n2) / (n1 * n2) + (g * g) / (2.0 * (n1 + n2))
    return g, math.sqrt(vg)


def se_from_ci(lo, hi):
    return (hi - lo) / (2.0 * Z975)


def pool_meta(yi, sei, method="DL"):
    v = [s * s for s in sei]
    k = len(yi)
    df = k - 1
    w_fe = [1.0 / vi for vi in v]
    sw_fe = sum(w_fe)
    mu_fe = sum(w * y for w, y in zip(w_fe, yi)) / sw_fe
    q = sum(w * (y - mu_fe) ** 2 for w, y in zip(w_fe, yi))
    i2 = max(0.0, (q - df) / q) * 100.0 if (df > 0 and q > 0.0) else 0.0
    c = sw_fe - sum(w * w for w in w_fe) / sw_fe
    if method == "DL":
        tau2 = max(0.0, (q - df) / c) if df > 0 else 0.0
    elif method == "HE":
        ybar = sum(yi) / k
        tau2 = max(0.0, sum((y - ybar) ** 2 for y in yi) / df - sum(v) / k) if df > 0 else 0.0
    elif method == "REML":
        tau2 = max(0.0, (q - df) / c) if df > 0 else 0.0
        for _ in range(200):
            w = [1.0 / (vi + tau2) for vi in v]
            sw = sum(w)
            mu = sum(wi * y for wi, y in zip(w, yi)) / sw
            p_diag = [wi - (wi * wi) / sw for wi in w]
            score = -0.5 * sum(p_diag) + 0.5 * sum((wi * wi) * ((y - mu) ** 2) for wi, y in zip(w, yi))
            sw2 = sum(wi * wi for wi in w)
            sw3 = sum(wi ** 3 for wi in w)
            info = 0.5 * (sw2 - 2.0 * sw3 / sw + (sw2 / sw) ** 2)
            tau2_new = max(0.0, tau2 + score / info)
            if abs(tau2_new - tau2) < 1e-12:
                tau2 = tau2_new
                break
            tau2 = tau2_new
    elif method == "PM":
        def q_gen(t2):
            w = [1.0 / (vi + t2) for vi in v]
            sw = sum(w)
            mu = sum(wi * y for wi, y in zip(w, yi)) / sw
            return sum(wi * (y - mu) ** 2 for wi, y in zip(w, yi))
        if q_gen(0.0) <= df:
            tau2 = 0.0
        else:
            lo, hi = 0.0, max(100.0, sum((y - mu_fe) ** 2 for y in yi) * 10.0 + 1.0)
            for _ in range(100):
                mid = 0.5 * (lo + hi)
                if q_gen(mid) > df:
                    lo = mid
                else:
                    hi = mid
            tau2 = 0.5 * (lo + hi)
    else:
        raise ValueError(method)
    w = [1.0 / (vi + tau2) for vi in v]
    sw = sum(w)
    mu = sum(wi * y for wi, y in zip(w, yi)) / sw
    se = math.sqrt(1.0 / sw)
    z = mu / se
    p = norm_two_tailed_p(z)
    return {
        "mu": mu,
        "lo": mu - Z975 * se,
        "hi": mu + Z975 * se,
        "p": p,
        "q": q,
        "i2": i2,
    }


def chi2_sf_approx_exact(x, df):
    if x <= 0.0:
        return 1.0
    a = df / 2.0
    z = x / 2.0
    if z < a + 1.0:
        term = 1.0 / a
        total = term
        n = 1
        while abs(term) > 1e-14 * abs(total) and n < 500:
            term *= z / (a + n)
            total += term
            n += 1
        cdf = total * math.exp(-z + a * math.log(z) - math.lgamma(a))
        return max(0.0, 1.0 - cdf)
    b = z + 1.0 - a
    c = 1e30
    d = 1.0 / b
    h = d
    for i in range(1, 500):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < 1e-30:
            d = 1e-30
        c = b + an / c
        if abs(c) < 1e-30:
            c = 1e-30
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-14:
            break
    return math.exp(-z + a * math.log(z) - math.lgamma(a)) * h


def main():
    xml_path = sys.argv[1] if len(sys.argv) > 1 else OFFICIAL_XML
    for label, path, expected in [
        ("PMC10334153.xml", xml_path, EXPECTED_XML_SHA256),
        ("PMC7749532.xml", RONDANELLI_XML, EXPECTED_R20_SHA256),
        ("els_mmc1.pdf", SUPP_PDF, EXPECTED_SUPP_SHA256),
    ]:
        if os.path.exists(path):
            actual = sha256_file(path)
            assert actual == expected, f"{label} SHA-256 mismatch: {actual}"
            print(f"SHA-256 VERIFIED {label}: {actual}")
        else:
            print(f"SHA-256 SKIPPED (file not local): {label}")

    r20 = [
        ("ALM (g)", 949.8, 783.7, 1115.8, -69.4, -843.7, 704.9, 3.611),
        ("HGS (kg)", 3.98, 3.20, 4.75, -1.47, -2.01, -0.92, 16.128),
        ("SPPB (score)", 2.60, 2.23, 2.98, 0.33, 0.19, 0.46, 15.963),
        ("Chair stand (s)", 8.20, 7.05, 9.35, -4.44, -5.85, -3.03, 19.251),
        ("TUG (s)", 2.95, 2.41, 3.49, -0.76, -1.07, -0.44, 16.585),
    ]
    n_e, n_c = 64, 63
    r20_true = {}
    print("\n1. Rondanelli 2020 (PMC7749532 Table 3) 8x SE-as-SD verification:")
    for name, me, le, ue, mc, lc, uc, pub in r20:
        se_e = (ue - le) / (2.0 * 1.96)
        se_c = (uc - lc) / (2.0 * 1.96)
        g_wrong, _ = hedges_g(me, se_e, n_e, mc, se_c, n_c)
        g_true, se_true = hedges_g(me, se_e * math.sqrt(n_e), n_e, mc, se_c * math.sqrt(n_c), n_c)
        r20_true[name] = (g_true, se_true)
        print(f"  {name:15s}: pub={pub:6.3f} | SE-as-SD={g_wrong:6.3f} | true_g={g_true:.3f} (SE={se_true:.3f}) | ratio={pub/g_true:.2f}x")

    s21 = [
        ("Lin (b) 2020", 0.098, -0.418, 0.615, "S"),
        ("Lin (a) 2020", 0.141, -0.376, 0.658, "S"),
        ("Rondanelli 2020", 3.611, 3.048, 4.174, "H_MISCLASS"),
        ("Yamada (b,d) 2019", 0.481, -0.043, 1.005, "H"),
        ("Yamada (b,c) 2019", -0.057, -0.574, 0.459, "H"),
        ("Englund (b) 2017", 0.632, 0.263, 1.001, "S"),
        ("Englund (a) 2017", -1.514, -1.923, -1.105, "S"),
        ("Molnar 2016", 0.263, -0.396, 0.922, "S"),
        ("Rondanelli 2016", 7.210, 6.269, 8.151, "S"),
        ("Bauer 2015", 0.018, -0.183, 0.219, "S"),
        ("Verreijen 2014", 0.519, 0.011, 1.027, "H"),
    ]
    y21 = [r[1] for r in s21]
    se21 = [se_from_ci(r[2], r[3]) for r in s21]
    raw21 = pool_meta(y21, se21, "DL")
    print(f"\n2. Fig S21 Whey+VitD Lean Mass (k=11):")
    print(f"  Published DL control: {raw21['mu']:.3f} [{raw21['lo']:.3f}, {raw21['hi']:.3f}] Q={raw21['q']:.2f} I2={raw21['i2']:.2f}% (printed 0.993 [0.112, 1.874])")
    y21_r20 = list(y21)
    se21_r20 = list(se21)
    y21_r20[2], se21_r20[2] = r20_true["ALM (g)"]
    fix21_r20 = pool_meta(y21_r20, se21_r20, "DL")
    print(f"  Fix R2020 only (DL):  {fix21_r20['mu']:.3f} [{fix21_r20['lo']:.3f}, {fix21_r20['hi']:.3f}] p={fix21_r20['p']:.3f}")
    y21_both = list(y21_r20)
    se21_both = list(se21_r20)
    g16_lm = 7.210 / math.sqrt(65.0)
    se16_lm = math.sqrt((69 + 61) / (69 * 61) + g16_lm * g16_lm / 260.0)
    y21_both[8], se21_both[8] = g16_lm, se16_lm
    for m in ("DL", "HE", "REML", "PM"):
        res = pool_meta(y21_both, se21_both, m)
        print(f"  Fix R2020+R2016 ({m:4s}): {res['mu']:.3f} [{res['lo']:.3f}, {res['hi']:.3f}] p={res['p']:.3f}")

    s23 = [
        ("Lin 2020", -0.061, -0.577, 0.456, "S"),
        ("Rondanelli 2020", 16.128, 14.115, 18.142, "H_MISCLASS"),
        ("Yamada (d,i) 2019", 0.558, 0.031, 1.085, "H"),
        ("Yamada (c,i) 2019", -0.177, -0.695, 0.340, "H"),
        ("Yamada (d,g) 2019", 0.131, -0.386, 0.648, "H"),
        ("Yamada (c,g) 2019", 0.395, -0.127, 0.916, "H"),
        ("Englund 2017", -0.342, -0.705, 0.020, "S"),
        ("Molnar 2016", 0.349, -0.312, 1.011, "S"),
        ("Rondanelli 2016", 9.280, 8.102, 10.459, "S"),
        ("Bauer 2015", 0.073, -0.155, 0.302, "S"),
        ("Verreijen 2014", -0.045, -0.533, 0.443, "H"),
    ]
    y23 = [r[1] for r in s23]
    se23 = [se_from_ci(r[2], r[3]) for r in s23]
    raw23 = pool_meta(y23, se23, "DL")
    print(f"\n3. Fig S23/S24 Whey+VitD Muscle Strength (k=11):")
    print(f"  Published DL control: {raw23['mu']:.3f} [{raw23['lo']:.3f}, {raw23['hi']:.3f}] Q={raw23['q']:.2f} I2={raw23['i2']:.2f}% (printed 2.005 [0.975, 3.035])")
    y23_both = list(y23)
    se23_both = list(se23)
    y23_both[1], se23_both[1] = r20_true["HGS (kg)"]
    g16_str = 9.280 / math.sqrt(65.0)
    se16_str = math.sqrt((69 + 61) / (69 * 61) + g16_str * g16_str / 260.0)
    y23_both[8], se23_both[8] = g16_str, se16_str
    for m in ("DL", "HE", "REML", "PM"):
        res = pool_meta(y23_both, se23_both, m)
        print(f"  Fix R2020+R2016 ({m:4s}): {res['mu']:.3f} [{res['lo']:.3f}, {res['hi']:.3f}] p={res['p']:.3f}")
    idx_h24 = [i for i, r in enumerate(s23) if r[4] == "H"]
    h24 = pool_meta([y23[i] for i in idx_h24], [se23[i] for i in idx_h24], "DL")
    print(f"  Fig S24 Healthy true (excl R2020): {h24['mu']:.3f} [{h24['lo']:.3f}, {h24['hi']:.3f}] p={h24['p']:.3f} (printed 2.387 [0.741, 4.032])")

    s25 = [
        ("Lin (q) 2020", 0.281, -0.238, 0.800, "S"),
        ("Rondanelli (r) 2020", 15.963, 13.969, 17.956, "H_MISCLASS"),
        ("Rondanelli (n) 2020", 19.251, 16.858, 21.643, "H_MISCLASS"),
        ("Rondanelli (k) 2020", 16.585, 14.516, 18.654, "H_MISCLASS"),
        ("Yamada (d,j) 2019", -0.352, -0.873, 0.168, "H"),
        ("Yamada (c,j) 2019", 0.104, -0.413, 0.621, "H"),
        ("Yamada (d,n) 2019", 0.379, -0.142, 0.900, "H"),
        ("Yamada (c,n) 2019", 0.196, -0.322, 0.714, "H"),
        ("Yamada (d,l) 2019", 0.480, -0.045, 1.004, "H"),
        ("Yamada (c,l) 2019", -0.040, -0.557, 0.476, "H"),
        ("Englund (r) 2017", -0.293, -0.655, 0.069, "S"),
        ("Englund (q) 2017", -0.541, -0.908, -0.174, "S"),
        ("Rondanelli 2016", 14.291, 12.520, 16.061, "S"),
        ("Bauer (r) 2015", 0.063, -0.162, 0.289, "S"),
        ("Bauer (q) 2015", 0.166, -0.060, 0.392, "S"),
        ("Bauer (n) 2015", 1.670, 1.390, 1.950, "S"),
        ("Verreijen (q) 2014", 0.000, -0.496, 0.496, "H"),
        ("Verreijen (n) 2014", 0.277, -0.214, 0.767, "H"),
    ]
    y25 = [r[1] for r in s25]
    se25 = [se_from_ci(r[2], r[3]) for r in s25]
    raw25 = pool_meta(y25, se25, "DL")
    idx_h26_pub = [i for i, r in enumerate(s25) if r[4] in ("H", "H_MISCLASS")]
    idx_h26_true = [i for i, r in enumerate(s25) if r[4] == "H"]
    h26_pub = pool_meta([y25[i] for i in idx_h26_pub], [se25[i] for i in idx_h26_pub], "DL")
    h26_true = pool_meta([y25[i] for i in idx_h26_true], [se25[i] for i in idx_h26_true], "DL")
    y25_fix = list(y25)
    se25_fix = list(se25)
    y25_fix[1], se25_fix[1] = r20_true["SPPB (score)"]
    y25_fix[2], se25_fix[2] = r20_true["Chair stand (s)"]
    y25_fix[3], se25_fix[3] = r20_true["TUG (s)"]
    g16_pf = 14.291 / math.sqrt(65.0)
    se16_pf = math.sqrt((69 + 61) / (69 * 61) + g16_pf * g16_pf / 260.0)
    y25_fix[12], se25_fix[12] = g16_pf, se16_pf
    fix25 = pool_meta(y25_fix, se25_fix, "DL")
    print(f"\n4. Fig S25/S26 Whey+VitD Physical Function (k=18):")
    print(f"  Published All (DL):   {raw25['mu']:.3f} [{raw25['lo']:.3f}, {raw25['hi']:.3f}] Q={raw25['q']:.2f} (printed 3.038 [2.196, 3.879])")
    print(f"  Fig S26 Healthy pub:  {h26_pub['mu']:.3f} [{h26_pub['lo']:.3f}, {h26_pub['hi']:.3f}] (printed 4.290 [2.714, 5.867])")
    print(f"  Fig S26 Healthy true: {h26_true['mu']:.3f} [{h26_true['lo']:.3f}, {h26_true['hi']:.3f}] p={h26_true['p']:.3f}")
    print(f"  Fig S25 All fixed:    {fix25['mu']:.3f} [{fix25['lo']:.3f}, {fix25['hi']:.3f}] p={fix25['p']:.4f} (still significant in sarcopenic trials)")

    q_tab3 = 31.0 / (1.0 - 0.8381)
    p_tab3 = chi2_sf_approx_exact(q_tab3, 31)
    p_s26_q = chi2_sf_approx_exact(3.038, 17)
    print(f"\n5. Heterogeneity math checks:")
    print(f"  Table 3 (df=31, I2=83.81%): implied Q={q_tab3:.2f}, true p={p_tab3:.2e} vs printed P=0.214")
    print(f"  Fig S26 footer (Q=3.038, df=17): true p={p_s26_q:.4f}, I2=0.00% vs printed p<0.0001, I2=98.44%")


if __name__ == "__main__":
    main()
