import json
import random
import subprocess
from pathlib import Path
from scipy import stats

root = Path(__file__).resolve().parents[1]
rng = random.Random(147)
tests = []


def pair(method, values, own, changed, unit="fraction", **extra):
    for reported, expected in [(own, "compatible"), (changed, "outside")]:
        recipe = dict(operation=method, reported=reported, unit=unit, **extra)
        tests.append(dict(recipe=recipe, inputs=values, expected=expected))


for _ in range(200):
    n, m = rng.randint(8, 150), rng.randint(8, 150)
    a, b = rng.randint(0, n), rng.randint(0, m)
    p = stats.fisher_exact([[a, n - a], [b, m - b]], alternative="two-sided").pvalue
    pair("fisher2x2", [a, n, b, m], f"{p:.6f}", "0.999" if p < 0.5 else "0.001", "p")
    df1, df2 = rng.randint(1, 25), rng.randint(5, 200)
    f = rng.randint(10, 800) / 100
    tail = stats.f.sf(f, df1, df2)
    pair("F", [f, df1, df2], f"{tail:.6f}", "0.999" if tail < 0.5 else "0.001", "p", places=2, operator="=")
    pct = 100 * a / n
    pair("percent", [a, n], f"{pct:.3f}", "99.99" if pct < 50 else "0.01", "%")
    pair("frequency", [n], f"{pct:.3f}", f"{50/n:.3f}", "%")
    tp, fp, tn, fn = [rng.randint(5, 250) for _ in range(4)]
    se = tp / (tp + fn)
    sp = tn / (tn + fp)
    prevalence = (tp + fn) / (tp + fn + fp + tn)
    precision = tp / (tp + fp)
    accuracy = (tp + tn) / (tp + tn + fp + fn)
    scores = [round(x, 4) for x in [se, sp, prevalence]]
    for method, ref in [("ppv", precision), ("npv", tn / (tn + fn))]:
        pair(method, scores, f"{ref:.4f}", "0.99" if ref < 0.5 else "0.01", places=[4, 4, 4])
    pair("accuracyRange", [*scores[:2], 4], f"{accuracy:.4f}", "1.0000")
    pair("f1Bound", [round(precision, 4), scores[0], 4], f"{2*tp/(2*tp+fp+fn):.4f}", "1.0000")

program = """
import fs from 'node:fs'
import {inspect} from './public/standard/0.2/check.mjs'
const t=JSON.parse(fs.readFileSync('public/standard/0.2/trial.json')).find(r=>r.id==='SOCIAL').test
const answers=JSON.parse(fs.readFileSync(0)).map(({recipe,inputs})=>{
  t.recipe=recipe
  t.record.sources[0].series.entries=inputs.map((value,i)=>({value,label:String(i)}))
  return inspect(t).status
})
process.stdout.write(JSON.stringify(answers))
"""
answers = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", program], input=json.dumps(tests).encode(), cwd=root))
assert len(answers) == len(tests)
for method in sorted({t["recipe"]["operation"] for t in tests}):
    subset = [(t, r) for t, r in zip(tests, answers) if t["recipe"]["operation"] == method]
    failures = [(t, r) for t, r in subset if r != t["expected"]]
    print(method, len(subset), len(failures), failures[:1])
assert all(t["expected"] == r for t, r in zip(tests, answers))
print("Known-compatible and deliberately changed cases", len(tests) // 2, "each")
