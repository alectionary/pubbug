import math
UNI = [
    ('Female', 112, 25, 148, 92, 2.78, 1.68, 4.62, 'CTRL'),
    ('Comorb', 119, 45, 141, 72, 1.35, 0.86, 2.11, 'CTRL'),
    ('Smk Unk', 3, 7, 101, 30, 0.13, 0.03, 0.52, 'CTRL'),
    ('Smk Nvr', 145, 71, 101, 30, 0.61, 0.37, 0.997, 'CTRL'),
    ('Smk Fmr', 11, 9, 101, 30, 0.36, 0.14, 0.96, 'CTRL'),
    ('BMI Unk', 7, 7, 105, 31, 0.29, 0.096, 0.91, 'CTRL'),
    ('BMI <30', 148, 79, 105, 31, 0.55, 2.27, 5.06, 'OUT'),
    ('O2 lo-hi', 137, 60, 22, 13, 0.67, 0.38, 1.19, 'O2'),
    ('O2 CPAP', 101, 44, 22, 13, 0.97, 0.55, 1.71, 'O2'),
]
MULTI = [
    ('O2 lo-hi', 0.39, 0.19, 0.82, 0.44),
    ('Smk Unk', 0.16, 0.04, 0.75, 0.31),
    ('BMI <30', 0.55, 0.31, 0.98, 0.28),
    ('Smk Fmr', 0.19, 0.06, 0.62, 0.002),
    ('BMI Unk', 0.13, 0.30, 0.53, 0.03),
]
se_floor = math.sqrt(1 / 22 + 1 / 13)
for name, a, b, c, d, por, plo, phi, kind in UNI:
    est = (a * d) / (b * c)
    se = math.sqrt(1/a + 1/b + 1/c + 1/d)
    lo, hi = math.exp(math.log(est) - 1.96 * se), math.exp(math.log(est) + 1.96 * se)
    pse = (math.log(phi) - math.log(plo)) / 3.92
    if kind == 'CTRL':
        assert abs(est - por) < 0.015 and abs(lo - plo) < 0.015 and abs(hi - phi) < 0.015
    elif kind == 'OUT':
        assert por < plo
    elif kind == 'O2':
        assert est > 1.0 and por < 1.0 and pse < se_floor
    print(f'{name:9s} exact={est:.2f} [{lo:.2f},{hi:.2f}] pub={por:.2f} [{plo},{phi}] pubSE={pse:.3f}')
print(f'No-O2 ref floor: SE>{se_floor:.3f}, HI/LO>{math.exp(3.92*se_floor):.2f}')
for name, aor, lo, hi, pp in MULTI:
    if aor < lo:
        print(f'MULTI {name:9s} AOR={aor} < CI_lo={lo} (OUTSIDE CI)')
        continue
    se = (math.log(hi) - math.log(lo)) / 3.92
    wp = math.erfc(abs(math.log(aor)) / se / math.sqrt(2))
    print(f'MULTI {name:9s} AOR={aor:.2f} [{lo},{hi}] Wald_p={wp:.4f} pub_p={pp} ratio={pp/wp:.2f}x')
