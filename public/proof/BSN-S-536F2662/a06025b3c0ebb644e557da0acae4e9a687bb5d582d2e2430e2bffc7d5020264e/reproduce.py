from math import exp, isclose
import pandas as pd
from lifelines import CoxPHFitter

data = pd.DataFrame({"T": [2] * 6 + [4] * 2, "x": [-1, 1] * 4})
model = CoxPHFitter().fit(data, duration_col="T")
subject = pd.DataFrame({"x": [0]})
ordinary = model.predict_survival_function(subject, times=[0, 2, 4])
conditioned = model.predict_survival_function(subject, times=[0, 2, 4], conditional_after=[0])
print("Time, ordinary, conditioned at zero, expected")
for t, hazard in [(0, 0), (2, 6 / 8), (4, 6 / 8 + 2 / 2)]:
    print(t, ordinary.loc[t, 0], conditioned.loc[t, 0], exp(-hazard))
print("Median", model.predict_median(subject), model.predict_median(subject, conditional_after=[0]))
assert isclose(ordinary.loc[2, 0], exp(-6 / 8))
assert isclose(ordinary.loc[4, 0], exp(-1.75))
print("Zero boundary and same curve", isclose(ordinary.loc[0, 0], 1) and ordinary.equals(conditioned))
