---
name: verify-formal
description: Unified entrypoint for PubBug formal verification (6 deadlock-free TLA+/TLC statechart models, 13 TLA+ escapes/mutants, and Z3 SMT proof suite with 19 UNSAT theorems and 8 SAT mutants).
---

# Verify Formal (PubBug)

Run the full deadlock-free TLA+/TLC + Z3 formal verification suite and all negative-control guards:

```bash
node scripts/formal-verify.mjs --prove-guards
bash formal/run-tlc.sh
python3 -B formal/verify_pubbug_z3.py
```

See [`formal/STATECHART.md`](../../../formal/STATECHART.md) and [`.agents/skills/pubbug-formal-verify/SKILL.md`](../pubbug-formal-verify/SKILL.md) for the full model-to-code mapping, bounds, and maintenance rules.
