from math import erfc, sqrt
import pandas as pd
import scikit_posthocs as sp

names = ["C", "B", "A"]
cols = pd.CategoricalIndex(names, categories=names, ordered=True)
x = pd.DataFrame([[1, 2, 3]] * 10, columns=cols)
print("Wide", sp.test_page(x, sort=True, alternative="greater"))
print("Explicit order", sp.test_page(x.to_numpy(), alternative="greater"))
L = 10 * (1 * 1 + 2 * 2 + 3 * 3)
z = (L - 120 - 0.5) / sqrt(20)
print("Expected", erfc(z / sqrt(2)) / 2, z)
