from fractions import Fraction as F

def harmonic(p, r):
    return F(0) if p + r == 0 else 2 * p * r / (p + r)

def equal_fold_floor(k, p, r):
    def vertex(m):
        whole = int(m * k)
        rest = m * k - whole
        v = [F(1)] * whole
        if rest:
            v.append(rest)
        return v + [F(0)] * (k - len(v))
    a, b = vertex(p), vertex(r)[::-1]
    return sum(harmonic(x, y) for x, y in zip(a, b)) / k

def band(x):
    return x - F(5, 10000), x + F(5, 10000)

train = dict(acc=F("0.955"), p=F("0.948"), r=F("0.962"), f1=F("0.915"), fpr=F("0.082"), spec=F("0.897"))
test = dict(acc=F("0.891"), p=F("0.883"), r=F("0.908"), f1=F("0.896"), fpr=F("0.147"), spec=F("0.842"))

for label, m in (("Training", train), ("Testing", test)):
    total = m["fpr"] + m["spec"]
    lo = band(m["fpr"])[0] + band(m["spec"])[0]
    hi = band(m["fpr"])[1] + band(m["spec"])[1]
    assert hi < 1
    print(f"{label} FPR + specificity = {float(total):.1%} (band {float(lo):.1%} to {float(hi):.1%}, expected 100.0%)")

p_lo, r_lo = band(train["p"])[0], band(train["r"])[0]
f1_hi = band(train["f1"])[1]
single_lo = harmonic(p_lo, r_lo)
assert single_lo > f1_hi
print(f"Training F1 (one evaluation): >= {float(single_lo):.2%} vs printed {float(train['f1']):.1%}")

for k in range(1, 25):
    fl = equal_fold_floor(k, p_lo, r_lo)
    assert fl > f1_hi
print(f"Training F1 (equal folds k=1..24): k=5 >= {float(equal_fold_floor(5, p_lo, r_lo)):.2%}, k=10 >= {float(equal_fold_floor(10, p_lo, r_lo)):.2%}, k=24 >= {float(equal_fold_floor(24, p_lo, r_lo)):.2%}")

balanced_lo = r_lo - F(2, 3) * (1 - p_lo)
assert balanced_lo > f1_hi
print(f"Training F1 (any number of class-balanced folds): >= {float(balanced_lo):.2%}")

t_lo = harmonic(band(test["p"])[0], band(test["r"])[0])
t_hi = harmonic(band(test["p"])[1], band(test["r"])[1])
assert t_lo <= band(test["f1"])[1] and t_hi >= band(test["f1"])[0]
print(f"Testing F1 control: {float(test['f1']):.1%} fits rounding band ({float(t_lo):.2%} to {float(t_hi):.2%})")

for name, p_val, r_val, f_plot in (("Decision tree", F("0.951"), F("0.968"), F("0.832")), ("Random forest", F("0.964"), F("0.975"), F("0.883"))):
    floor = p_val + r_val - 1
    assert floor - F(2, 100) > f_plot + F(1, 100)
    print(f"{name} training F-score: plotted ~{float(f_plot):.1%} vs unrestricted floor ~{float(floor):.1%}")

for label, m in (("Training", train), ("Testing", test)):
    a, p, r, f, s = m["acc"], m["p"], m["r"], m["fpr"], m["spec"]
    pi_apr = (1 - a) / (1 - r + r * (1 - p) / p)
    pi_ars = (a - s) / (r - s)
    pi_prf = (p * f) / (r * (1 - p) + p * f)
    assert abs(pi_ars - pi_apr) > F(2, 10)
    print(f"{label} pooled implied prevalence: (A,P,R)={float(pi_apr):.1%}, (P,R,FPR)={float(pi_prf):.1%}, (A,R,Spec)={float(pi_ars):.1%}")
