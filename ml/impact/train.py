import gzip
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, average_precision_score
from sklearn.preprocessing import StandardScaler

from train_split import fold

def fit(rows, *, C=0.1):
    x = np.asarray([r[1] for r in rows], dtype=float)
    y = np.asarray([r[2] for r in rows], dtype=int)
    n = Counter(r[0] for r in rows)
    weight = np.asarray([1 / n[r[0]] for r in rows])
    weight /= weight.mean()
    scaler = StandardScaler().fit(x, sample_weight=weight)
    model = LogisticRegression(C=C, max_iter=500).fit(scaler.transform(x), y, sample_weight=weight)
    coef = model.coef_[0] / scaler.scale_
    flattened = dict(weights=coef.tolist(), bias=float(model.intercept_[0] - scaler.mean_ @ coef))
    def predict(values):
        return model.predict_proba(scaler.transform(np.asarray(values, dtype=float)))[:, 1]
    return flattened, predict


def evaluate(rows, predict):
    x = np.asarray([r[1] for r in rows])
    y = np.asarray([r[2] for r in rows])
    scores = predict(x)
    keys = [r[0] for r in rows]
    metrics = dict(papers=len(set(keys)), rows=len(rows), positives=int(y.sum()))
    if len(set(y)) != 2:
        return metrics
    metrics.update(auc=round(float(roc_auc_score(y, scores)), 4),
                   ap=round(float(average_precision_score(y, scores)), 4),
                   baseRate=round(float(y.mean()), 4),
                   baseline=round(float(roc_auc_score(y, x[:, 0])), 4))
    pairs = {}
    for key, label, score in zip(keys, y, scores):
        pairs.setdefault(key, [[], []])[label].append(score)
    wins = [np.mean([float(a > b) + 0.5 * (a == b) for a in pos for b in neg])
            for neg, pos in pairs.values() if neg and pos]
    if wins:
        metrics.update(withinPaperAuc=round(float(np.mean(wins)), 4), mixedPapers=len(wins))
    return metrics


def train(history, external):
    train_set = [r for r in history if fold(r["journal"]) != 0]
    test_set = [r for r in history if fold(r["journal"]) == 0]
    assert not {p["uid"] for p in train_set} & {p["uid"] for p in test_set}
    assert not {p["uid"] for p in history} & {e[0] for e in external}
    def rows(data):
        return [(p["uid"], x, y) for p in data for x, y in p["rows"]]
    def issues(data, kind):
        return [(p["uid"], x, p["y"]) for p in data for k, x in p["evidence"] if k == kind]
    def counts(data):
        return dict(retractions=sum(p["y"] for p in data), corrections=sum(1-p["y"] for p in data))
    _, sanity = fit([("a", [-5], 0), ("b", [5], 1)], C=1000)
    low, high = sanity([[-5], [5]])
    assert low < 0.01 and high > 0.99, (low, high)
    learn = rows(train_set)
    test = rows(test_set)
    model, predict = fit(learn)
    metrics = dict(training=counts([p for p in train_set if p["rows"]]), holdout=counts([p for p in test_set if p["rows"]]),
                   trainedRows=len(learn), historical=evaluate(test, predict), external=evaluate(external, predict))
    for label in [0, 1]:
        metrics[["corrections", "retractions"][label]] = evaluate(rows([p for p in test_set if p["y"] == label]), predict)
    history_models = {}
    for kind in ["t", "f"]:
        subset = issues(train_set, kind)
        if sum(r[2] for r in subset) < 5:
            continue
        model2, risk = fit(subset)
        holdout = issues(test_set, kind)
        history_models[kind] = dict(model=model2, train=len(subset), positive=sum(x[2] for x in subset), test=evaluate(holdout, risk))
    golden = []
    rng = np.random.default_rng(42)
    for i in rng.choice(len(external), 40, replace=False):
        uid, x, _ = external[i]
        golden.append(dict(uid=uid, x=x, expected=float(predict([x])[0])))
    print(json.dumps(metrics), flush=True)
    print(json.dumps(history_models), flush=True)
    assert metrics["historical"]["auc"] > metrics["historical"]["baseline"]
    assert metrics["external"]["auc"] > metrics["external"]["baseline"]
    assert metrics["external"]["withinPaperAuc"] > 0.5
    return dict(model=model, metrics=metrics, historyModels=history_models, golden=golden)


if __name__ == "__main__":
    data = gzip.decompress(Path("inputs.gz").read_bytes())
    run = train(**json.loads(data))
    run["sourceSha256"] = hashlib.sha256(data).hexdigest()
    Path("trained.json").write_text(json.dumps(run, indent=2) + "\n")
