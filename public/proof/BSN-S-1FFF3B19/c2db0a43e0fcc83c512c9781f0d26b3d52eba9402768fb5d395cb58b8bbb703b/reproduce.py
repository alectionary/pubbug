import numpy as np
from sksurv.metrics import cumulative_dynamic_auc
from sksurv.util import Surv

y = Surv.from_arrays([True] * 5, [1, 2, 3, 4, 5])
risk = np.array([1, 1, 0, 0, 0], dtype=np.uint8)
pairs = [a > b for a in risk[:2] for b in risk[2:]]
print("Correctly ordered pairs", sum(pairs), "of", len(pairs))
for scores in (risk, risk.astype(float), risk + 1):
    auc, mean = cumulative_dynamic_auc(y, y, scores, times=[2])
    print(scores.dtype, scores, auc[0], mean)
