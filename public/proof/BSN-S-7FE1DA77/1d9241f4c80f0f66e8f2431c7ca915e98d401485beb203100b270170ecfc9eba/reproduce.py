from itertools import combinations
import numpy as np
from skbio.diversity.alpha import simpson

for counts in ([17, 1], [9, 9]):
    labels = [i for i, size in enumerate(counts) for _ in range(size)]
    pairs = [a != b for a, b in combinations(labels, 2)]
    print(counts, "Different species", sum(pairs), "of", len(pairs))
    for dtype in (np.uint8, np.int64):
        x = np.array(counts, dtype=dtype)
        print(x.dtype, "finite", simpson(x, finite=True), "default", simpson(x))
