from fractions import Fraction
from math import sqrt

tickets = range(1, 201)
winners = {n for n in tickets if n % 20 in (10, 11)}

def squared_mcc(chosen):
    hits = len(chosen & winners)
    size = len(chosen)
    return Fraction((200 * hits - 20 * size) ** 2,
                    size * (200 - size) * 20 * 180)

scores = [squared_mcc(set(range(1, k + 1))) for k in range(1, 200)]
best = max(scores)
cuts = [k for k, score in enumerate(scores, 1) if score == best]
assert best == Fraction(1, 191) and cuts == [9, 191]
assert squared_mcc(winners) == 1
print("Perfect rule, MCC = 1")
print("Best single cut, MCC =", round(sqrt(best), 8))
print("Cut after ticket", cuts[0], "or", cuts[1])
print("Check covers 199 cuts in both directions.")
