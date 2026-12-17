import math


def sd_lower_bound(n, k, threshold, mean_upper=46.15, max_age=66.0, divisor=None):
    excess = (k - 1) * (threshold - mean_upper) + (max_age - mean_upper)
    younger_age = mean_upper - excess / (n - k)
    assert younger_age >= 35.0
    ss = (
        (k - 1) * (threshold - mean_upper) ** 2
        + (max_age - mean_upper) ** 2
        + excess * excess / (n - k)
    )
    denom = n if divisor is None else divisor
    return math.sqrt(ss / denom), younger_age


gao_methods_min_mean = (36 * 60 + 28 * 35) / 64
gao_sd_n, gao_young = sd_lower_bound(64, 28, 60.0)
gao_sd_n1, _ = sd_lower_bound(64, 28, 60.0, divisor=63)

jia_sd_n, jia_young = sd_lower_bound(62, 35, 50.0)
jia_sd_n1, _ = sd_lower_bound(62, 35, 50.0, divisor=61)
jia_sd_655, _ = sd_lower_bound(62, 35, 50.0, max_age=65.5)

print("Reported summary in both papers: ages 35 to 66, mean 46.1 +/- 4.9 SD (max SD < 4.95)")
print(f"Gao (2020) Methods (36 >= 60, 28 >= 35): minimum possible mean = {gao_methods_min_mean:.4f} yr (vs 46.15 max)")
print(f"Gao (2020) Table 1 (28 >= 60, n = 64):   SD bound approximately {gao_sd_n:.4f} yr (pop n), approximately {gao_sd_n1:.4f} yr (sample n-1); younger age = {gao_young:.2f}")
print(f"Jia (2020) Table 1 (35 >= 50, n = 62):   SD bound approximately {jia_sd_n:.4f} yr (pop n), approximately {jia_sd_n1:.4f} yr (sample n-1); younger age = {jia_young:.2f}")
print(f"Jia (2020) sensitivity (max = 65.5):     SD bound approximately {jia_sd_655:.4f} yr (still > 4.95)")

assert gao_methods_min_mean > 46.15
assert gao_sd_n > 12.42
assert jia_sd_n > 5.29
assert jia_sd_655 > 4.95
